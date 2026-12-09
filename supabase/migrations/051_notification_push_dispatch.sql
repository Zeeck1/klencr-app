-- Dispatch Expo push notifications when a row is inserted into public.notifications.
-- Uses pg_net (enabled by default on Supabase) to call the Expo Push API asynchronously.

CREATE EXTENSION IF NOT EXISTS pg_net WITH SCHEMA extensions;

CREATE OR REPLACE FUNCTION public.dispatch_expo_push_for_notification()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  token_row RECORD;
  push_title TEXT;
  push_body TEXT;
BEGIN
  push_body := coalesce(nullif(trim(NEW.message), ''), 'You have a new update on Flip.');
  push_title := CASE NEW.type
    WHEN 'message' THEN 'New message'
    WHEN 'comment' THEN 'New advice'
    WHEN 'reaction' THEN 'New reaction'
    WHEN 'follow' THEN 'New follower'
    WHEN 'payment' THEN 'Subscription update'
    ELSE 'Flip'
  END;

  FOR token_row IN
    SELECT upt.expo_push_token
    FROM public.user_push_tokens upt
    WHERE upt.user_id = NEW.user_id
  LOOP
    PERFORM net.http_post(
      url := 'https://exp.host/--/api/v2/push/send',
      headers := jsonb_build_object(
        'Content-Type', 'application/json',
        'Accept', 'application/json'
      ),
      body := jsonb_build_object(
        'to', token_row.expo_push_token,
        'title', push_title,
        'body', push_body,
        'sound', 'default',
        'priority', 'high',
        'data', jsonb_build_object(
          'notificationId', NEW.id::text,
          'type', NEW.type,
          'conversationId', coalesce(NEW.conversation_id::text, ''),
          'postId', coalesce(NEW.post_id::text, ''),
          'actorId', coalesce(NEW.actor_id::text, '')
        )
      )
    );
  END LOOP;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS on_notification_dispatch_push ON public.notifications;
CREATE TRIGGER on_notification_dispatch_push
  AFTER INSERT ON public.notifications
  FOR EACH ROW
  EXECUTE FUNCTION public.dispatch_expo_push_for_notification();
