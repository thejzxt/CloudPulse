import { Request, Response } from 'express';
import { sendSuccess } from '../../utils/response';
import { recordAuditLog } from '../audit/audit.service';
import { getCurrentUserProfile, loginUser, registerUser } from './auth.service';

export async function registerController(req: Request, res: Response) {
  const result = await registerUser(req.body, req.ip);
  sendSuccess(res, result, 201, 'Registration successful');
}

export async function loginController(req: Request, res: Response) {
  const result = await loginUser(req.body, req.ip);
  sendSuccess(res, result, 200, 'Login successful');
}

export async function logoutController(req: Request, res: Response) {
  if (req.user) {
    await recordAuditLog({
      actorId: req.user.id,
      actorEmail: req.user.email,
      action: 'AUTH_LOGOUT',
      entityType: 'USER',
      entityId: req.user.id,
      ipAddress: req.ip,
    });
  }
  sendSuccess(res, { loggedOut: true }, 200, 'Logged out successfully');
}

export async function meController(req: Request, res: Response) {
  const profile = await getCurrentUserProfile(req.user!.id);
  sendSuccess(res, profile);
}
