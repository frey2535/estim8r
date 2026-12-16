# Takeoff recognition and responsiveness regression

## Root causes
- Raster scale referenced an undeclared variable; the exception was swallowed and produced empty raster detection.
- Tesseract 7 defaults to text output, not a flat words array. Request blocks and extract word boxes from the nested result.
- The workspace independently indexed the same drawing for documents, interactive geometry, and AI; an AI click could capture the empty pre-index legend.
- The detector ran synchronously on the browser UI thread and shared one time budget across all plans. Later plans and seeds could be silently skipped.
- CAD compound paths containing many disconnected traced symbols were discarded based on their aggregate bounding box.
- The generic marker size limit was stricter than the actual measured device paint boundary. The accuracy harness also measures typed detections, not whether there is a real paintable count.
- The old state-updater closure could consume the wrong marks snapshot for quotes and selection; a zero result removed previous AI takeoff.

## Verification and limits
- The new `workerRecognition.test.js` exercises the real worker entry point, progress messages, compound PDF geometry, nested OCR words, bounded raster extraction, per-sheet scope and preservation of manual/corrected/failed-sheet marks.
- Soccer Pavilion repository fixture still reports 129/129 typed detections in its existing independent benchmark. **That does not establish 129 counted/painted devices.** The production count gate improved from 1 to 11 actual countable devices, all with paintable outlines. The fixture does not contain measured boundaries for many of the typed reference positions; 198 candidates are unresolved (including unknown candidates and text-only matches). Do not use the typed benchmark as a production quantity claim.
- Pottsville typed OS/WP check remains 15/15, with zero typed extras. Its unfiltered extras remain a known limitation.
- Original user-provided 85-page 121 Madison PDF checked locally (not committed): pages 75 and 77 are raster-only letter-size sheets. At the former 1.35x cap, OCR emitted 77 and 110 words respectively; at the 4.5M-pixel desktop cap, native PDF.js rendering and Tesseract 7 emitted 534 and 743 words respectively, classifying the lighting and power plans. OCR errors remain apparent in fine print, and full symbol counts/perimeters are NOT independently verified. This verifies the OCR/pixel-budget path, not a complete takeoff.
- The full standalone suite initially had 8 failing test files; all eight reproduce against the unmodified main revision. These are not suppressed or relabeled. The focused CI and new production-gate regression are the release checks.
- No production deployment, no private drawing files or estimate data modified. Live-device latency and full original-PDF takeoff accuracy require further validation.
