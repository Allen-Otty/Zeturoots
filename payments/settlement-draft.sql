-- Review-only SQL. Not a migration; requires baseline schema and staging validation.
create schema if not exists zr_finance;
revoke all on schema zr_finance from public, anon, authenticated;
create table zr_finance.intents (
 reference text primary key,
 user_id uuid not null references public.profiles(id),
 provider text not null check(provider in ('paystack','pesapal','mpesa')),
 amount_minor bigint not null check(amount_minor > 0),
 currency text not null check(currency = 'KES'),
 coins bigint not null check(coins > 0),
 created_at timestamptz not null default now()
);
create table zr_finance.settlements (
 reference text primary key references zr_finance.intents(reference),
 provider text not null,
 transaction_id text not null check(length(trim(transaction_id)) > 0),
 amount_minor bigint not null check(amount_minor > 0),
 currency text not null check(currency = 'KES'),
 settled_at timestamptz not null default now(),
 unique(provider,transaction_id)
);
-- Each journal row represents a balanced pair of monetary postings.
create table zr_finance.journal (
 reference text primary key references zr_finance.settlements(reference),
 debit_account text not null,
 credit_account text not null,
 amount_minor bigint not null check(amount_minor > 0),
 currency text not null check(currency = 'KES'),
 check(debit_account <> credit_account)
);
alter table zr_finance.intents enable row level security;
alter table zr_finance.settlements enable row level security;
alter table zr_finance.journal enable row level security;
revoke all on all tables in schema zr_finance from public, anon, authenticated, service_role;
create function zr_finance.reject_mutation() returns trigger language plpgsql set search_path='' as $$
begin raise exception 'financial history is append only'; end $$;
create trigger settlement_immutable before update or delete on zr_finance.settlements for each row execute function zr_finance.reject_mutation();
create trigger journal_immutable before update or delete on zr_finance.journal for each row execute function zr_finance.reject_mutation();
create trigger intent_immutable before update or delete on zr_finance.intents for each row execute function zr_finance.reject_mutation();
-- Only a trusted backend may invoke after authoritative provider verification.
create function public.zr_settle_funding(p_reference text,p_provider text,p_transaction text,p_amount bigint,p_currency text)
returns boolean language plpgsql security definer set search_path='' as $$
declare i zr_finance.intents; s zr_finance.settlements;
begin
 select * into strict i from zr_finance.intents where reference=p_reference for update;
 if p_provider is distinct from i.provider or p_amount is distinct from i.amount_minor or p_currency is distinct from i.currency or p_transaction is null or length(trim(p_transaction))=0 then
 raise exception 'verification mismatch'; end if;
 select * into s from zr_finance.settlements where reference=p_reference;
 if found then
 if s.transaction_id is distinct from p_transaction then raise exception 'settlement conflict'; end if;
 return false;
 end if;
 insert into zr_finance.settlements(reference,provider,transaction_id,amount_minor,currency) values(i.reference,i.provider,p_transaction,i.amount_minor,i.currency);
 insert into zr_finance.journal(reference,debit_account,credit_account,amount_minor,currency) values(i.reference,'provider_clearing:'||i.provider,'customer_wallet_liability',i.amount_minor,i.currency);
 insert into public.wallets(user_id,balance) values(i.user_id,i.coins) on conflict(user_id) do update set balance=public.wallets.balance+i.coins,updated_at=now();
 insert into public.coin_ledger(user_id,bucket,delta,kind,ref,meta) values(i.user_id,'balance',i.coins,'topup','zr-funding:'||i.reference,jsonb_build_object('reference',i.reference,'provider',i.provider));
 return true;
end $$;
revoke execute on function public.zr_settle_funding(text,text,text,bigint,text) from public,anon,authenticated;
grant execute on function public.zr_settle_funding(text,text,text,bigint,text) to service_role;

-- Server-only intent creation; pricing is read from the existing catalogue.
create function public.zr_create_funding_intent(p_user uuid,p_package text,p_provider text,p_reference text)
returns jsonb language plpgsql security definer set search_path='' as $$
declare pkg public.coin_packages; i zr_finance.intents;
begin
 if p_reference is null or p_reference !~ '^[A-Za-z0-9_-]{16,128}$' then raise exception 'invalid reference'; end if;
 select * into strict pkg from public.coin_packages where id=p_package and active;
 insert into zr_finance.intents(reference,user_id,provider,amount_minor,currency,coins)
 values(p_reference,p_user,p_provider,pkg.price_kes::bigint*100,'KES',pkg.coins) returning * into i;
 return jsonb_build_object('reference',i.reference,'provider',i.provider,'amountMinor',i.amount_minor,'currency',i.currency);
end $$;
revoke execute on function public.zr_create_funding_intent(uuid,text,text,text) from public,anon,authenticated;
grant execute on function public.zr_create_funding_intent(uuid,text,text,text) to service_role;
