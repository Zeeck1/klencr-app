-- 065: Ensure pg_net, user_push_tokens, and on_notification_dispatch_push trigger
-- are active for TestFlight / production iOS & Android remote push notifications.

CREATE EXTENSION IF NOT EXISTS pg_net WITH SCHEMA extensions;

CREATE OR REPLACE FUNCTION public.dispatch_expo_push_for_notification()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, net, extensions
AS $$
DECLARE
  token_row RECORD;
  push_title TEXT;
  push_body TEXT;
BEGIN
  push_body := coalesce(nullif(trim(NEW.message), ''), 'You have a new update on klencr.');
  push_title := CASE NEW.type
    WHEN 'message' THEN 'New message'
    WHEN 'comment' THEN 'New advice'
    WHEN 'advice' THEN 'New advice'
    WHEN 'reply' THEN 'New reply'
    WHEN 'reaction' THEN 'New reaction'
    WHEN 'follow' THEN 'New follower'
    WHEN 'payment' THEN 'Subscription update'
    ELSE 'klencr'
  END;

  BEGIN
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
          'channelId', 'default',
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
  EXCEPTION
    WHEN OTHERS THEN
      RAISE WARNING 'dispatch_expo_push_for_notification failed for %: %', NEW.id, SQLERRM;
  END;

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS on_notification_dispatch_push ON public.notifications;
CREATE TRIGGER on_notification_dispatch_push
  AFTER INSERT ON public.notifications
  FOR EACH ROW
  EXECUTE FUNCTION public.dispatch_expo_push_for_notification();
