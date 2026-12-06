-- ============================================================
--   नारी DESIGNS — Hardened Supabase Schema (Supabase Auth + RLS)
--   Paste this into Supabase -> SQL Editor -> Run
-- ============================================================

-- 1. User Profiles Table (linked 1:1 to auth.users)
CREATE TABLE IF NOT EXISTS public.profiles (
  id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  phone text DEFAULT '',
  full_name text DEFAULT '',
  role text NOT NULL DEFAULT 'customer' CHECK (role IN ('customer', 'admin')),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- 2. User Tailoring Measurements Table (linked to profiles.id)
CREATE TABLE IF NOT EXISTS public.measurements (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid UNIQUE NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  bust_chest text DEFAULT '',
  natural_waist text DEFAULT '',
  full_hip text DEFAULT '',
  shoulder_width text DEFAULT '',
  armhole text DEFAULT '',
  sleeve_length text DEFAULT '',
  sleeve_opening text DEFAULT '',
  bottom_length text DEFAULT '',
  waist_belt text DEFAULT '',
  ankle_opening text DEFAULT '',
  extra_measurements jsonb NOT NULL DEFAULT '[]'::jsonb,
  notes text DEFAULT '',
  updated_at timestamptz NOT NULL DEFAULT now()
);

-- 3. Our Work Gallery Table
CREATE TABLE IF NOT EXISTS public.work_gallery (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  title text NOT NULL,
  image text NOT NULL,
  description text DEFAULT '',
  sort_order integer NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now()
);

-- 4. Helper: Check if current authenticated user is admin
CREATE OR REPLACE FUNCTION public.is_admin()
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (
    SELECT 1 FROM public.profiles
    WHERE id = auth.uid() AND role = 'admin'
  );
$$;

-- 5. Trigger: Auto-create profile on Supabase Auth signup
CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  INSERT INTO public.profiles (id, full_name, phone, role)
  VALUES (
    NEW.id,
    COALESCE(NEW.raw_user_meta_data->>'full_name', ''),
    COALESCE(NEW.phone, NEW.raw_user_meta_data->>'phone', ''),
    'customer'
  )
  ON CONFLICT (id) DO NOTHING;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS on_auth_user_created ON auth.users;
CREATE TRIGGER on_auth_user_created
  AFTER INSERT ON auth.users
  FOR EACH ROW EXECUTE FUNCTION public.handle_new_user();

-- 6. Trigger: Prevent customers from escalating their own role
CREATE OR REPLACE FUNCTION public.prevent_role_escalation()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NEW.role IS DISTINCT FROM OLD.role AND NOT public.is_admin() THEN
    RAISE EXCEPTION 'Only admins can change user roles.';
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_prevent_role_escalation ON public.profiles;
CREATE TRIGGER trg_prevent_role_escalation
  BEFORE UPDATE ON public.profiles
  FOR EACH ROW EXECUTE FUNCTION public.prevent_role_escalation();

-- 7. Enable Row Level Security (RLS)
ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.measurements ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.work_gallery ENABLE ROW LEVEL SECURITY;

-- 8. Profiles Policies (own row only)
CREATE POLICY "Users can view own profile"
  ON public.profiles FOR SELECT
  USING (auth.uid() = id);

CREATE POLICY "Users can update own profile"
  ON public.profiles FOR UPDATE
  USING (auth.uid() = id)
  WITH CHECK (auth.uid() = id);

-- 9. Measurements Policies (own row only)
CREATE POLICY "Users can view own measurements"
  ON public.measurements FOR SELECT
  USING (auth.uid() = user_id);

CREATE POLICY "Users can insert own measurements"
  ON public.measurements FOR INSERT
  WITH CHECK (auth.uid() = user_id);

CREATE POLICY "Users can update own measurements"
  ON public.measurements FOR UPDATE
  USING (auth.uid() = user_id)
  WITH CHECK (auth.uid() = user_id);

CREATE POLICY "Users can delete own measurements"
  ON public.measurements FOR DELETE
  USING (auth.uid() = user_id);

-- 10. Work Gallery Policies (public read, admin-only write)
CREATE POLICY "Public can view work_gallery"
  ON public.work_gallery FOR SELECT
  USING (true);

CREATE POLICY "Admins can insert work_gallery"
  ON public.work_gallery FOR INSERT
  WITH CHECK (public.is_admin());

CREATE POLICY "Admins can update work_gallery"
  ON public.work_gallery FOR UPDATE
  USING (public.is_admin())
  WITH CHECK (public.is_admin());

CREATE POLICY "Admins can delete work_gallery"
  ON public.work_gallery FOR DELETE
  USING (public.is_admin());

-- 11. Storage Bucket & Policies for Gallery Images
INSERT INTO storage.buckets (id, name, public)
VALUES ('work-gallery', 'work-gallery', true)
ON CONFLICT (id) DO NOTHING;

CREATE POLICY "Public can view gallery images"
  ON storage.objects FOR SELECT
  USING (bucket_id = 'work-gallery');

CREATE POLICY "Admins can upload gallery images"
  ON storage.objects FOR INSERT
  WITH CHECK (bucket_id = 'work-gallery' AND public.is_admin());

CREATE POLICY "Admins can update gallery images"
  ON storage.objects FOR UPDATE
  USING (bucket_id = 'work-gallery' AND public.is_admin());

CREATE POLICY "Admins can delete gallery images"
  ON storage.objects FOR DELETE
  USING (bucket_id = 'work-gallery' AND public.is_admin());
