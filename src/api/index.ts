import { Router } from 'express';
import { apiRouter as baseApiRouter } from './helpers.ts';
import { authRouter } from './routes/auth.ts';
import { adminRouter } from './routes/admin.ts';
import { publicRouter } from './routes/member.ts';
import { googleAuthRouter } from './routes/googleAuth.ts';
import { calendarRouter } from './routes/calendar.ts';
import { pushRouter } from './routes/push.ts';
import { merchAdminRouter, merchPublicRouter } from './routes/merch.ts';
import { guestPublicRouter } from './routes/guestLinks.ts';
import { passwordResetRouter } from './routes/passwordReset.ts';
import { joinRequestsRouter, joinRouter } from './routes/join.ts';

export const apiRouter = baseApiRouter;

// Mount modular sub-routers
// Club-Hub zuerst, damit /admin/merch und /public/merch nicht in den
// allgemeinen Routern landen.
apiRouter.use('/admin/merch', merchAdminRouter);
apiRouter.use('/public/merch', merchPublicRouter);
apiRouter.use('/auth', authRouter);
apiRouter.use('/password-reset', passwordResetRouter);
apiRouter.use('/admin/join-requests', joinRequestsRouter);
apiRouter.use('/admin', adminRouter);
apiRouter.use('/calendar', calendarRouter);
apiRouter.use('/public/guest-link', guestPublicRouter);
apiRouter.use('/public/auth/google', googleAuthRouter);
apiRouter.use('/public/join', joinRouter);
apiRouter.use('/public', publicRouter);
apiRouter.use('/push', pushRouter);
