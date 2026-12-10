import { createClient } from '@supabase/supabase-js';

const supabaseUrl = 'https://vytxbxcyftnurgplvnzc.supabase.co';

const supabaseKey = 'YOUR_PUBLISHABLE_KEY';

export const supabase = createClient(
  supabaseUrl,
  supabaseKey
);
