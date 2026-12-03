-- Allow arbitrary attachment MIME types in the existing private bucket.
-- Preserve company isolation policies and file size limit.
update storage.buckets set allowed_mime_types = null where id = 'estim8r-estimate-photos';
