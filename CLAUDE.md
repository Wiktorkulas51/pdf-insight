# PDF Insight

Start with README.md for runtime boundaries and AI_LOG.md for known failure modes. Keep both current when changing the pipeline.

- Use Node 22.23+ and npm ci. Run npm run lint, npm test and npm run build before pushing. Run npm run smoke explicitly against a live demo only when one inference is acceptable.
- Treat PDF text, OCR, filenames, persisted history and model responses as untrusted. Never log document contents or send an original PDF to the API.
- src/lib/schema.ts defines the contract. Preserve all public fields. The model cannot set fileName or pages. Validate at both network boundaries.
- Keep the Vite base, Pages workflow, Worker origin and OCR paths aligned. Never expose credentials via VITE_ variables. Deploy the Worker separately.
- Regression checks: Polish and English, 360 px, keyboard, damaged PDF, prompt injection, amendment page with no text, JSON round trip, reload history. Use fictitious data. Do not commit recruitment attachments.
- Avoid hard-coded facts, document-specific overrides or precomputed example results. Keep interface copy in Polish and analysis in the document language.
