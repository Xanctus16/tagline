-- clear_waitlist_on_ticket() is a trigger function. Triggers fire without the EXECUTE
-- privilege, so revoking it only stops it being called through the API.
revoke execute on function public.clear_waitlist_on_ticket() from public, anon, authenticated;
