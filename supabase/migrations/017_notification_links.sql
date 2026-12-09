-- Link notifications to the resource they represent so a tap can deep-link
-- from the notifications feed to the associated post / user / settings screen.
--
-- `post_id`  is used by notification types that refer to a specific post
--            (e.g. `comment`, `reaction`).
-- `actor_id` is the user who caused the notification
--            (e.g. commenter, reactor, new follower) — also used to open their profile.
--
-- Both are nullable so existing rows and payment/system notifications remain valid.

ALTER TABLE public.notifications
  ADD COLUMN IF NOT EXISTS post_id  UUID NULL REFERENCES public.questions(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS actor_id UUID NULL REFERENCES public.users(id)     ON DELETE SET NULL;

COMMENT ON COLUMN public.notifications.post_id  IS
  'Post this notification refers to (e.g. the post that was commented on). Nullable for non-post notifications.';
COMMENT ON COLUMN public.notifications.actor_id IS
  'User who caused this notification (commenter / reactor / follower). Nullable for system notifications.';

CREATE INDEX IF NOT EXISTS idx_notifications_post_id  ON public.notifications(post_id);
CREATE INDEX IF NOT EXISTS idx_notifications_actor_id ON public.notifications(actor_id);

NOTIFY pgrst, 'reload schema';
