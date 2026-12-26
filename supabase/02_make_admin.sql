-- Run AFTER you created your user in Supabase > Authentication > Users > Add user.
-- This makes that one account the website administrator.

insert into public.admins (user_id)
select id from auth.users where lower(email) = lower('esampallybunny083@gmail.com')
on conflict do nothing;

-- Check: this must return exactly one row with your email.
select u.email, a.created_at from public.admins a join auth.users u on u.id = a.user_id;
