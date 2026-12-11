import { IncidentStatus, Severity } from '@prisma/client';
import { z } from 'zod';

export const incidentIdParamSchema = z.object({
  id: z.string().min(1),
});

export const listIncidentsQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(25),
  status: z.nativeEnum(IncidentStatus).optional(),
  severity: z.nativeEnum(Severity).optional(),
  serviceId: z.string().min(1).optional(),
  assignedToId: z.string().min(1).optional(),
  search: z.string().trim().max(100).optional(),
});

export const createIncidentSchema = z.object({
  title: z.string().trim().min(3).max(200),
  description: z.string().trim().min(5).max(5000),
  severity: z.nativeEnum(Severity).default(Severity.WARNING),
  serviceId: z.string().min(1).nullable().optional(),
  alertId: z.string().min(1).nullable().optional(),
  assignedToId: z.string().min(1).nullable().optional(),
});

export const updateIncidentSchema = z.object({
  title: z.string().trim().min(3).max(200).optional(),
  description: z.string().trim().min(5).max(5000).optional(),
  severity: z.nativeEnum(Severity).optional(),
  status: z.nativeEnum(IncidentStatus).optional(),
  assignedToId: z.string().min(1).nullable().optional(),
  resolutionNotes: z.string().trim().max(5000).nullable().optional(),
});

export const addIncidentNoteSchema = z.object({
  content: z.string().trim().min(1, 'Note content is required').max(3000),
});
