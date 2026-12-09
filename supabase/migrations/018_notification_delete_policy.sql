-- Allow users to permanently delete their own notifications
-- (the initial schema only granted SELECT / UPDATE / INSERT on `notifications`).
-- Used by the swipe-to-remove action on the notifications screen.

DROP POLICY IF EXISTS "Users can delete own notifications" ON public.notifications;

CREATE POLICY "Users can delete own notifications"
  ON public.notifications FOR DELETE
  TO authenticated
  USING (user_id = auth.uid());

NOTIFY pgrst, 'reload schema';
