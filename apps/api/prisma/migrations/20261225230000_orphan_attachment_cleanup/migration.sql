CREATE INDEX "Attachment_state_readyAt_idx" ON "Attachment"("state", "readyAt");
CREATE INDEX "Message_file_attachment_reference_idx"
  ON "Message" (("content"::jsonb ->> 'attachmentId'))
  WHERE "kind" = 'FILE';
