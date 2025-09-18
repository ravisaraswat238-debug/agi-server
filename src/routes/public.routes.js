// @ts-check
import { Router } from 'express';
import { getPublicReportByNumber } from '../controllers/report.controller.js';

const router = Router();

//Get single report
router.get('/:reportNumber', getPublicReportByNumber);

export default router;