import { NextFunction, Request, Response } from 'express';
import { AnyZodObject, ZodSchema } from 'zod';

interface ValidationSchemas {
  body?: ZodSchema;
  query?: ZodSchema;
  params?: ZodSchema;
}

export function validate(schemas: ValidationSchemas | AnyZodObject) {
  return (req: Request, _res: Response, next: NextFunction) => {
    try {
      if ('parse' in schemas) {
        req.body = schemas.parse(req.body);
      } else {
        if (schemas.params) {
          req.params = schemas.params.parse(req.params);
        }
        if (schemas.query) {
          req.query = schemas.query.parse(req.query);
        }
        if (schemas.body) {
          req.body = schemas.body.parse(req.body);
        }
      }
      next();
    } catch (error) {
      next(error);
    }
  };
}
