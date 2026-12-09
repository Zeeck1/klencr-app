-- Rename Thoughts product terminology to Advices in schema metadata and stored notifications.

COMMENT ON COLUMN public.comments.parent_id IS
  'Direct parent advice; null = top-level. Replies must share post_id with parent.';

UPDATE public.notifications
SET message = REPLACE(message, 'replied to your thought', 'replied to your advice')
WHERE message LIKE '%replied to your thought%';

UPDATE public.notifications
SET message = REPLACE(message, 'commented on your post', 'left advice on your post')
WHERE type = 'comment'
  AND message LIKE '%commented on your post%';
