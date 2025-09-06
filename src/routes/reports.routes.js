// @ts-check
import { Router } from 'express';
import { createMulterImage, uploadSpecimen } from '../lib/upload.js';
import {
  SubmitBodyBase,
  DetailsSchemaByType,
} from '../dto/reportSchemas.js';
import { deleteReportByNumber, downloadCard, downloadLarge, getReportByNumber, listReports, submitReport, updateReportByNumber } from '../controllers/report.controller.js';
import { PrismaClient } from '../generated/prisma/index.js';
const prisma = new PrismaClient();

const router = Router();
const uploadImg = createMulterImage({ maxMB: 3 });

function parseMaybeJson(v) {
  if (typeof v === 'string') { try { return JSON.parse(v); } catch { return v; } }
  return v;
}

router.post('/submit', uploadImg.single('specimen'), async (req, res, next) => {
  try {
    const body = {
      ...req.body,
      details: parseMaybeJson(req.body.details),
      templateCardVersion: req.body.templateCardVersion || process.env.DEFAULT_CARD_VERSION,
      templateSheetVersion: req.body.templateSheetVersion || process.env.DEFAULT_SHEET_VERSION,
    };

    // 1) Parse the outer body shape
    const parsed = SubmitBodyBase.parse(body);

    // 2) Validate details according to the selected type
    const detailsSchema = DetailsSchemaByType[parsed.type];
    const details = detailsSchema.parse(parsed.details);

    // 3) Call service
    const result = await submitReport({
      type: parsed.type,
      reportNumber: parsed.reportNumber,                  // optional; DB default if omitted
      details,
      specimenFileBuffer: req.file?.buffer,
      templateCardVersion: parsed.templateCardVersion,
      templateSheetVersion: parsed.templateSheetVersion,
    });

    res.status(201).json({ ok: true, report: result });
  } catch (err) { next(err); }
})

//Get card report
router.get('/:reportNumber/card.png',  downloadCard);

//Get Large report
router.get('/:reportNumber/large.png', downloadLarge);

//Get all report
router.get('/', listReports); 

//Get single report
router.get('/by-number/:reportNumber', getReportByNumber);

//Delete report
router.delete('/by-number/:reportNumber', deleteReportByNumber);

//Edit report
router.put('/by-number/:reportNumber', uploadSpecimen.single('specimen'), updateReportByNumber);

export default router;