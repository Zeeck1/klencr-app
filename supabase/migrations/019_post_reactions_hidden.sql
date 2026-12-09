-- Per-post setting that lets the post owner hide the list of reactors
-- (avatar stack under the reactions) from other users. Reaction counts stay visible;
-- only the identities of who reacted are obscured when this is ON.
--
-- Toggled from the post's kebab menu (own post only).

ALTER TABLE public.questions
  ADD COLUMN IF NOT EXISTS reactions_hidden BOOLEAN NOT NULL DEFAULT false;

COMMENT ON COLUMN public.questions.reactions_hidden IS
  'When true, other users do not see the reactor avatars/list for this post. Owner always sees their own reactors.';

NOTIFY pgrst, 'reload schema';
