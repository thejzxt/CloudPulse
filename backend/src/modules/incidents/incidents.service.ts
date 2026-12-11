import { IncidentStatus, NotificationType, Prisma, RoleName, Severity } from '@prisma/client';
import { prisma } from '../../config/prisma';
import { emitMonitoringEvent } from '../../sockets/socketServer';
import { BadRequestError, ForbiddenError, NotFoundError } from '../../utils/errors';
import { recordAuditLog } from '../audit/audit.service';
import { createNotificationForUser, notifyActiveUsers } from '../notifications/notifications.service';

const ALLOWED_INCIDENT_TRANSITIONS: Record<IncidentStatus, IncidentStatus[]> = {
  [IncidentStatus.OPEN]: [
    IncidentStatus.OPEN,
    IncidentStatus.INVESTIGATING,
    IncidentStatus.RESOLVED,
    IncidentStatus.CLOSED,
  ],
  [IncidentStatus.INVESTIGATING]: [
    IncidentStatus.INVESTIGATING,
    IncidentStatus.RESOLVED,
    IncidentStatus.CLOSED,
  ],
  [IncidentStatus.RESOLVED]: [
    IncidentStatus.RESOLVED,
    IncidentStatus.INVESTIGATING,
    IncidentStatus.CLOSED,
  ],
  [IncidentStatus.CLOSED]: [IncidentStatus.CLOSED],
};

const incidentInclude = {
  service: { select: { id: true, name: true, category: true, currentStatus: true } },
  alert: { select: { id: true, title: true, severity: true, status: true } },
  assignedTo: { select: { id: true, name: true, email: true } },
  createdBy: { select: { id: true, name: true, email: true } },
};

export async function listIncidents(params: {
  page: number;
  limit: number;
  status?: IncidentStatus;
  severity?: Severity;
  serviceId?: string;
  assignedToId?: string;
  search?: string;
}) {
  const where: Prisma.IncidentWhereInput = {};
  if (params.status) where.status = params.status;
  if (params.severity) where.severity = params.severity;
  if (params.serviceId) where.serviceId = params.serviceId;
  if (params.assignedToId) where.assignedToId = params.assignedToId;
  if (params.search) {
    where.OR = [
      { title: { contains: params.search } },
      { description: { contains: params.search } },
    ];
  }

  const skip = (params.page - 1) * params.limit;
  const [items, total] = await Promise.all([
    prisma.incident.findMany({
      where,
      orderBy: { createdAt: 'desc' },
      skip,
      take: params.limit,
      include: incidentInclude,
    }),
    prisma.incident.count({ where }),
  ]);

  return {
    items,
    pagination: {
      page: params.page,
      limit: params.limit,
      total,
      totalPages: Math.max(1, Math.ceil(total / params.limit)),
    },
  };
}

export async function getIncidentById(id: string) {
  const incident = await prisma.incident.findUnique({
    where: { id },
    include: {
      ...incidentInclude,
      notes: {
        orderBy: { createdAt: 'asc' },
        include: {
          author: { select: { id: true, name: true, email: true } },
        },
      },
    },
  });

  if (!incident) {
    throw new NotFoundError('Incident not found');
  }

  return incident;
}

export async function createIncident(
  input: {
    title: string;
    description: string;
    severity: Severity;
    serviceId?: string | null;
    alertId?: string | null;
    assignedToId?: string | null;
  },
  actor: { id: string; email: string; role: RoleName; ipAddress?: string },
) {
  if (input.assignedToId && actor.role !== RoleName.ADMIN) {
    throw new ForbiddenError('Only administrators can assign incidents');
  }

  let serviceId = input.serviceId ?? null;
  if (input.alertId) {
    const alert = await prisma.alert.findUnique({ where: { id: input.alertId } });
    if (!alert) {
      throw new BadRequestError('Referenced alert not found');
    }
    if (!serviceId && alert.serviceId) {
      serviceId = alert.serviceId;
    }
  }

  if (serviceId) {
    const svc = await prisma.service.findUnique({ where: { id: serviceId } });
    if (!svc) {
      throw new BadRequestError('Referenced service not found');
    }
  }

  if (input.assignedToId) {
    const assignee = await prisma.user.findUnique({ where: { id: input.assignedToId } });
    if (!assignee || !assignee.isActive) {
      throw new BadRequestError('Assigned operator does not exist or is inactive');
    }
  }

  const incident = await prisma.incident.create({
    data: {
      title: input.title,
      description: input.description,
      severity: input.severity,
      serviceId,
      alertId: input.alertId ?? null,
      assignedToId: input.assignedToId ?? null,
      createdById: actor.id,
      status: IncidentStatus.OPEN,
    },
    include: incidentInclude,
  });

  emitMonitoringEvent('incident:created', incident);

  if (incident.assignedToId) {
    await createNotificationForUser({
      userId: incident.assignedToId,
      type: NotificationType.INCIDENT_ASSIGNED,
      title: `Incident assigned: ${incident.title}`,
      message: `You have been assigned to ${incident.severity} incident "${incident.title}".`,
      severity: incident.severity,
      relatedEntityType: 'INCIDENT',
      relatedEntityId: incident.id,
    });
  }

  await recordAuditLog({
    actorId: actor.id,
    actorEmail: actor.email,
    action: 'INCIDENT_CREATED',
    entityType: 'INCIDENT',
    entityId: incident.id,
    details: {
      title: incident.title,
      severity: incident.severity,
      serviceId: incident.serviceId,
      alertId: incident.alertId,
      assignedToId: incident.assignedToId,
    },
    ipAddress: actor.ipAddress,
  });

  return incident;
}

export async function updateIncident(
  id: string,
  input: {
    title?: string;
    description?: string;
    severity?: Severity;
    status?: IncidentStatus;
    assignedToId?: string | null;
    resolutionNotes?: string | null;
  },
  actor: { id: string; email: string; role: RoleName; ipAddress?: string },
) {
  const existing = await prisma.incident.findUnique({ where: { id } });
  if (!existing) {
    throw new NotFoundError('Incident not found');
  }

  if (input.assignedToId !== undefined && actor.role !== RoleName.ADMIN) {
    throw new ForbiddenError('Only administrators can assign or reassign incidents');
  }

  if (
    actor.role === RoleName.OPERATOR &&
    existing.assignedToId &&
    existing.assignedToId !== actor.id
  ) {
    throw new ForbiddenError('Operators can only update incidents assigned to them');
  }

  if (input.assignedToId) {
    const assignee = await prisma.user.findUnique({ where: { id: input.assignedToId } });
    if (!assignee || !assignee.isActive) {
      throw new BadRequestError('Assigned operator does not exist or is inactive');
    }
  }

  const data: Prisma.IncidentUpdateInput = {};
  if (input.title !== undefined) data.title = input.title;
  if (input.description !== undefined) data.description = input.description;
  if (input.severity !== undefined) data.severity = input.severity;
  if (input.resolutionNotes !== undefined) data.resolutionNotes = input.resolutionNotes;
  if (input.assignedToId !== undefined) {
    data.assignedTo = input.assignedToId
      ? { connect: { id: input.assignedToId } }
      : { disconnect: true };
  }
  if (input.status !== undefined) {
    const allowedTargets = ALLOWED_INCIDENT_TRANSITIONS[existing.status];
    if (!allowedTargets.includes(input.status)) {
      throw new BadRequestError(
        `Invalid status transition from ${existing.status} to ${input.status}`,
      );
    }
    data.status = input.status;
    if (input.status === IncidentStatus.RESOLVED && !existing.resolvedAt) {
      data.resolvedAt = new Date();
    }
    if (input.status === IncidentStatus.CLOSED && !existing.closedAt) {
      data.closedAt = new Date();
      if (!existing.resolvedAt) {
        data.resolvedAt = new Date();
      }
    }
  }

  const updated = await prisma.incident.update({
    where: { id },
    data,
    include: incidentInclude,
  });

  emitMonitoringEvent('incident:updated', updated);

  if (input.assignedToId && input.assignedToId !== existing.assignedToId) {
    await createNotificationForUser({
      userId: input.assignedToId,
      type: NotificationType.INCIDENT_ASSIGNED,
      title: `Incident assigned: ${updated.title}`,
      message: `You have been assigned to ${updated.severity} incident "${updated.title}".`,
      severity: updated.severity,
      relatedEntityType: 'INCIDENT',
      relatedEntityId: updated.id,
    });
  }

  if (
    input.status === IncidentStatus.RESOLVED &&
    existing.status !== IncidentStatus.RESOLVED
  ) {
    await notifyActiveUsers({
      type: NotificationType.INCIDENT_RESOLVED,
      title: `Incident resolved: ${updated.title}`,
      message: `Incident "${updated.title}" was marked as RESOLVED by ${actor.email}.`,
      severity: Severity.INFO,
      relatedEntityType: 'INCIDENT',
      relatedEntityId: updated.id,
    });
  }

  await recordAuditLog({
    actorId: actor.id,
    actorEmail: actor.email,
    action: 'INCIDENT_UPDATED',
    entityType: 'INCIDENT',
    entityId: updated.id,
    details: {
      previousStatus: existing.status,
      newStatus: updated.status,
      assignedToId: updated.assignedToId,
      updatedFields: Object.keys(input),
    },
    ipAddress: actor.ipAddress,
  });

  return updated;
}

export async function addIncidentNote(
  incidentId: string,
  content: string,
  actor: { id: string; email: string; role: RoleName; ipAddress?: string },
) {
  const incident = await prisma.incident.findUnique({ where: { id: incidentId } });
  if (!incident) {
    throw new NotFoundError('Incident not found');
  }

  if (
    actor.role === RoleName.OPERATOR &&
    incident.assignedToId &&
    incident.assignedToId !== actor.id
  ) {
    throw new ForbiddenError('Operators can only add notes to incidents assigned to them or unassigned');
  }

  const note = await prisma.incidentNote.create({
    data: {
      incidentId,
      authorId: actor.id,
      content,
    },
    include: {
      author: { select: { id: true, name: true, email: true } },
    },
  });

  emitMonitoringEvent('incident:updated', { id: incidentId, noteAdded: note });

  await recordAuditLog({
    actorId: actor.id,
    actorEmail: actor.email,
    action: 'INCIDENT_NOTE_ADDED',
    entityType: 'INCIDENT',
    entityId: incidentId,
    details: { noteId: note.id },
    ipAddress: actor.ipAddress,
  });

  return note;
}
