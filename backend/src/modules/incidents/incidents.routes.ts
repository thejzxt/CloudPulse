import { Router } from 'express';
import { z } from 'zod';
import { authenticate } from '../../middleware/auth';
import { validate } from '../../middleware/validate';
import { asyncHandler } from '../../utils/asyncHandler';
import { sendPaginated, sendSuccess } from '../../utils/response';
import {
  addIncidentNote,
  createIncident,
  getIncidentById,
  listIncidents,
  updateIncident,
} from './incidents.service';
import {
  addIncidentNoteSchema,
  createIncidentSchema,
  incidentIdParamSchema,
  listIncidentsQuerySchema,
  updateIncidentSchema,
} from './incidents.schema';

export const incidentsRouter = Router();

incidentsRouter.use(authenticate);

incidentsRouter.get(
  '/',
  validate({ query: listIncidentsQuerySchema }),
  asyncHandler(async (req, res) => {
    const query = req.query as unknown as z.infer<typeof listIncidentsQuerySchema>;
    const result = await listIncidents(query);
    sendPaginated(res, result.items, result.pagination);
  }),
);

incidentsRouter.post(
  '/',
  validate({ body: createIncidentSchema }),
  asyncHandler(async (req, res) => {
    const incident = await createIncident(req.body, {
      id: req.user!.id,
      email: req.user!.email,
      role: req.user!.role,
      ipAddress: req.ip,
    });
    sendSuccess(res, incident, 201, 'Incident created');
  }),
);

incidentsRouter.get(
  '/:id',
  validate({ params: incidentIdParamSchema }),
  asyncHandler(async (req, res) => {
    const incident = await getIncidentById(String(req.params.id));
    sendSuccess(res, incident);
  }),
);

incidentsRouter.patch(
  '/:id',
  validate({ params: incidentIdParamSchema, body: updateIncidentSchema }),
  asyncHandler(async (req, res) => {
    const incident = await updateIncident(String(req.params.id), req.body, {
      id: req.user!.id,
      email: req.user!.email,
      role: req.user!.role,
      ipAddress: req.ip,
    });
    sendSuccess(res, incident, 200, 'Incident updated');
  }),
);

incidentsRouter.post(
  '/:id/notes',
  validate({ params: incidentIdParamSchema, body: addIncidentNoteSchema }),
  asyncHandler(async (req, res) => {
    const note = await addIncidentNote(String(req.params.id), req.body.content, {
      id: req.user!.id,
      email: req.user!.email,
      role: req.user!.role,
      ipAddress: req.ip,
    });
    sendSuccess(res, note, 201, 'Incident note added');
  }),
);
