import { createClient } from '@supabase/supabase-js';

const supabaseUrl = 'https://vytxbxcyftnurgplvnzc.supabase.co';

const supabaseKey = 'sb_publishable_kEqA-W4ubrXUOLDOZxvDiw_-JS712el';

export const supabase = createClient(
  supabaseUrl,
  supabaseKey
);
