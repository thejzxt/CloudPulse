import { Request, Response } from 'express';
import { sendPaginated, sendSuccess } from '../../utils/response';
import { createUser, deleteUser, getUserById, listUsers, updateUser } from './users.service';

export async function listUsersController(req: Request, res: Response) {
  const query = req.query as unknown as Parameters<typeof listUsers>[0];
  const result = await listUsers(query);
  sendPaginated(res, result.items, result.pagination);
}

export async function getUserController(req: Request, res: Response) {
  const user = await getUserById(String(req.params.id));
  sendSuccess(res, user);
}

export async function createUserController(req: Request, res: Response) {
  const user = await createUser(req.body, {
    id: req.user!.id,
    email: req.user!.email,
    ipAddress: req.ip,
  });
  sendSuccess(res, user, 201, 'User created successfully');
}

export async function updateUserController(req: Request, res: Response) {
  const user = await updateUser(String(req.params.id), req.body, {
    id: req.user!.id,
    email: req.user!.email,
    ipAddress: req.ip,
  });
  sendSuccess(res, user, 200, 'User updated successfully');
}

export async function deleteUserController(req: Request, res: Response) {
  await deleteUser(String(req.params.id), {
    id: req.user!.id,
    email: req.user!.email,
    ipAddress: req.ip,
  });
  sendSuccess(res, { deleted: true }, 200, 'User deleted successfully');
}
