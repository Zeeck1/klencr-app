-- Store which reaction a user gave so notification UI can show the real emoji (😄 🧠 🔥).

ALTER TABLE public.notifications
  ADD COLUMN IF NOT EXISTS reaction_type TEXT NULL
  CHECK (reaction_type IS NULL OR reaction_type IN ('funny', 'smart', 'god'));

COMMENT ON COLUMN public.notifications.reaction_type IS
  'Reaction emoji category when type = reaction (funny / smart / god). Nullable for other notification types.';

NOTIFY pgrst, 'reload schema';
