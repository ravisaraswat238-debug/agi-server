import { Router } from 'express';
import { getMe, loginAdmin, logoutAdmin } from '../controllers/auth.controller.js';
import { requireAdminAuth } from '../middleware/requireAdminAuth.js';
const router = Router();

router.post("/login", loginAdmin);

router.post('/logout', logoutAdmin);

router.get('/me', requireAdminAuth, getMe);

export default router;