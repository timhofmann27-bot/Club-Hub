
import { Request } from 'express';

declare global {
  namespace Express {
    interface Request {
      requestId?: string;
      admin?: {
        id: number;
        username: string;
      };
      account?: { id: number; username: string };
      role?: 'admin' | 'member';
      person?: {
        id: number;
        user_id: number;
        name: string;
        role: string;
      };
    }
  }
}
