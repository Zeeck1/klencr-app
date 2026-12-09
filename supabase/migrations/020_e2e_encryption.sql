-- ============================================
-- 020: End-to-end encryption key storage
-- ============================================

ALTER TABLE public.users
  ADD COLUMN IF NOT EXISTS public_key TEXT;

COMMENT ON COLUMN public.users.public_key IS
  'Base64-encoded X25519 public key for end-to-end encrypted chat.';

-- Allow authenticated users to update their own public_key
-- (the existing UPDATE policy on users should already allow this,
--  but adding an explicit one is harmless if missing.)

NOTIFY pgrst, 'reload schema';
