-- CarolSol Novo — Fase 1: schema do banco (Postgres)
-- Idempotente: pode ser aplicado várias vezes sem duplicar nada.
-- Agenda única (Carol): a constraint de exclusão impede sobreposição de
-- agendamentos ativos — dupla reserva é impossível no nível do banco.

-- gen_random_uuid() é nativo do Postgres 13+ (sem extensão).

-- ---------------------------------------------------------------- categorias
create table if not exists categorias (
  id          uuid primary key default gen_random_uuid(),
  codigo      text not null unique,
  nome        text not null,
  descricao   text,
  foto_url    text,
  ordem       int  not null default 0,
  ativo       boolean not null default true,
  criado_em   timestamptz not null default now(),
  atualizado_em timestamptz not null default now()
);

-- ------------------------------------------------------------------ serviços
create table if not exists servicos (
  id               uuid primary key default gen_random_uuid(),
  codigo           text not null unique,
  categoria_id     uuid not null references categorias(id) on delete restrict,
  nome             text not null,
  descricao        text,
  foto_url         text,
  preco_base       numeric(12,2),
  preco_tipo       text not null default 'fixo' check (preco_tipo in ('fixo','a_partir_de')),
  duracao_min      int  not null check (duracao_min between 5 and 1440),
  sinal_tipo       text not null default 'nenhum' check (sinal_tipo in ('nenhum','fixo','percentual')),
  sinal_valor      numeric(12,2) not null default 0 check (sinal_valor >= 0),
  precisa_avaliacao boolean not null default false,
  retorno_dias     int check (retorno_dias is null or retorno_dias > 0),
  garantia_dias    int not null default 30 check (garantia_dias >= 0),
  mostrar_site     boolean not null default true,
  mostrar_whatsapp boolean not null default true,
  ativo            boolean not null default true,
  ordem            int not null default 0,
  criado_em        timestamptz not null default now(),
  atualizado_em    timestamptz not null default now()
);
create index if not exists servicos_categoria_idx on servicos(categoria_id, ativo, ordem);

-- Grade de preços: comprimento × gramas (combos de mega hair)
create table if not exists grade_precos (
  id          uuid primary key default gen_random_uuid(),
  servico_id  uuid not null references servicos(id) on delete cascade,
  comprimento text not null,
  gramas      int  not null check (gramas > 0),
  preco       numeric(12,2) not null check (preco >= 0),
  unique (servico_id, comprimento, gramas)
);

-- Ajustes de preço: botões (ex.: tubos de tinta, comprimento do tratamento).
-- duracao_min, quando preenchida, é a duração TOTAL do serviço com o ajuste
-- (substitui servicos.duracao_min); quando nula, mantém a duração base.
create table if not exists ajustes (
  id          uuid primary key default gen_random_uuid(),
  servico_id  uuid not null references servicos(id) on delete cascade,
  rotulo      text not null,
  preco       numeric(12,2) not null check (preco >= 0),
  duracao_min int check (duracao_min is null or duracao_min between 5 and 1440),
  ordem       int not null default 0
);
create index if not exists ajustes_servico_idx on ajustes(servico_id, ordem);

-- ----------------------------------------------------------------- opcionais
create table if not exists opcionais (
  id          uuid primary key default gen_random_uuid(),
  codigo      text not null unique,
  nome        text not null,
  descricao   text,
  preco       numeric(12,2) not null default 0 check (preco >= 0),
  duracao_min int not null default 0 check (duracao_min between 0 and 1440),
  ativo       boolean not null default true,
  ordem       int not null default 0,
  criado_em   timestamptz not null default now(),
  atualizado_em timestamptz not null default now()
);

-- Ajustes próprios de um opcional (ex.: coloração por tubo).
-- preco/duracao_min substituem os valores base do opcional.
create table if not exists opcional_ajustes (
  id          uuid primary key default gen_random_uuid(),
  opcional_id uuid not null references opcionais(id) on delete cascade,
  rotulo      text not null,
  preco       numeric(12,2) not null check (preco >= 0),
  duracao_min int not null default 0 check (duracao_min between 0 and 1440),
  ordem       int not null default 0
);
create index if not exists opcional_ajustes_idx on opcional_ajustes(opcional_id, ordem);

create table if not exists servico_opcionais (
  servico_id  uuid not null references servicos(id) on delete cascade,
  opcional_id uuid not null references opcionais(id) on delete cascade,
  ordem       int not null default 0,
  primary key (servico_id, opcional_id)
);

-- ------------------------------------------------------------------ clientes
create table if not exists clientes (
  id          uuid primary key default gen_random_uuid(),
  telefone    text not null unique,  -- só dígitos, com DDI 55 (ex.: 5514999999999)
  nome        text not null,
  observacoes text,
  criado_em   timestamptz not null default now(),
  atualizado_em timestamptz not null default now()
);

-- -------------------------------------------------------------- agendamentos
create table if not exists agendamentos (
  id            uuid primary key default gen_random_uuid(),
  cliente_id    uuid not null references clientes(id) on delete restrict,
  servico_id    uuid not null references servicos(id) on delete restrict,
  inicio        timestamptz not null,
  duracao_min   int not null check (duracao_min between 5 and 1440),
  fim           timestamptz not null,          -- mantido por trigger
  periodo       tstzrange not null,            -- mantido por trigger
  preco_total   numeric(12,2) not null check (preco_total >= 0),
  sinal_valor   numeric(12,2) not null default 0 check (sinal_valor >= 0),
  sinal_status  text not null default 'nao_exigido'
                check (sinal_status in ('nao_exigido','aguardando','pago','simulado_pago')),
  status        text not null default 'confirmado'
                check (status in ('confirmado','aguardando_sinal','concluido','cancelado','remarcado')),
  canal         text not null default 'site' check (canal in ('site','whatsapp','admin')),
  snapshot      jsonb not null default '{}'::jsonb,
  avaliacao_id  uuid references agendamentos(id) on delete set null,
  legado        boolean not null default false,
  referencia_externa text,
  criado_em     timestamptz not null default now(),
  atualizado_em timestamptz not null default now()
);
create index if not exists agendamentos_inicio_idx on agendamentos(inicio);
create index if not exists agendamentos_cliente_idx on agendamentos(cliente_id, inicio desc);
create index if not exists agendamentos_status_idx on agendamentos(status, inicio);

-- Trigger: mantém fim/periodo coerentes com inicio + duracao_min.
create or replace function agendamentos_periodo() returns trigger as $$
begin
  new.fim := new.inicio + (new.duracao_min * interval '1 minute');
  new.periodo := tstzrange(new.inicio, new.fim, '[)');
  new.atualizado_em := now();
  return new;
end;
$$ language plpgsql;

drop trigger if exists agendamentos_periodo_trg on agendamentos;
create trigger agendamentos_periodo_trg
  before insert or update of inicio, duracao_min on agendamentos
  for each row execute function agendamentos_periodo();

-- Anti-sobreposição: nenhum agendamento ativo pode ocupar o mesmo intervalo.
do $$
begin
  if not exists (
    select 1 from pg_constraint where conname = 'agendamentos_sem_sobreposicao'
  ) then
    alter table agendamentos
      add constraint agendamentos_sem_sobreposicao
      exclude using gist (periodo with &&)
      where (status in ('confirmado','aguardando_sinal'));
  end if;
end $$;

create table if not exists agendamento_opcionais (
  id             uuid primary key default gen_random_uuid(),
  agendamento_id uuid not null references agendamentos(id) on delete cascade,
  opcional_id    uuid references opcionais(id) on delete set null,
  nome           text not null,
  rotulo_ajuste  text,
  preco          numeric(12,2) not null check (preco >= 0),
  duracao_min    int not null default 0
);
create index if not exists agendamento_opcionais_idx on agendamento_opcionais(agendamento_id);

-- -------------------------------------------------------------------- fichas
create table if not exists fichas (
  id               uuid primary key default gen_random_uuid(),
  cliente_id       uuid not null references clientes(id) on delete restrict,
  agendamento_id   uuid references agendamentos(id) on delete set null,
  servico_nome     text not null,
  detalhes         jsonb not null default '{}'::jsonb,
  foto_antes_url   text,
  foto_depois_url  text,
  consentimento_foto boolean not null default false,
  orientacoes      text,
  ciencia_em       timestamptz,
  garantia_ate     date,
  retorno_em       date,
  criado_em        timestamptz not null default now()
);
create index if not exists fichas_cliente_idx on fichas(cliente_id, criado_em desc);

-- ----------------------------------------------------------------- lembretes
create table if not exists lembretes (
  id             uuid primary key default gen_random_uuid(),
  cliente_id     uuid not null references clientes(id) on delete cascade,
  agendamento_id uuid references agendamentos(id) on delete cascade,
  ficha_id       uuid references fichas(id) on delete cascade,
  tipo           text not null check (tipo in ('confirmacao','lembrete_24h','lembrete_2h','retorno','pos_atendimento')),
  agendado_para  timestamptz not null,
  enviado_em     timestamptz,
  status         text not null default 'pendente'
                 check (status in ('pendente','enviado','simulado','falhou','cancelado')),
  mensagem       text,
  tentativas     int not null default 0,
  criado_em      timestamptz not null default now()
);
create index if not exists lembretes_fila_idx on lembretes(status, agendado_para);

-- ---------------------------------------------------------------- avaliações
create table if not exists avaliacoes (
  id             uuid primary key default gen_random_uuid(),
  agendamento_id uuid not null references agendamentos(id) on delete cascade,
  cliente_id     uuid not null references clientes(id) on delete cascade,
  nota           int not null check (nota between 1 and 5),
  comentario     text,
  criado_em      timestamptz not null default now(),
  unique (agendamento_id)
);

-- ------------------------------------------------------------------- eventos
create table if not exists eventos (
  id         uuid primary key default gen_random_uuid(),
  tipo       text not null,
  referencia text,
  dados      jsonb not null default '{}'::jsonb,
  criado_em  timestamptz not null default now()
);
create index if not exists eventos_tipo_idx on eventos(tipo, criado_em desc);

-- -------------------------------------------------------------- configurações
create table if not exists configuracoes (
  chave         text primary key,
  valor         text not null,
  atualizado_em timestamptz not null default now()
);

-- --------------------------------------------------------- acesso da cliente
create table if not exists codigos_acesso (
  id         uuid primary key default gen_random_uuid(),
  telefone   text not null,
  codigo_hash text not null,
  expira_em  timestamptz not null,
  tentativas int not null default 0,
  usado_em   timestamptz,
  criado_em  timestamptz not null default now()
);
create index if not exists codigos_acesso_idx on codigos_acesso(telefone, criado_em desc);

create table if not exists sessoes_cliente (
  id         uuid primary key default gen_random_uuid(),
  cliente_id uuid not null references clientes(id) on delete cascade,
  token_hash text not null unique,
  expira_em  timestamptz not null,
  criado_em  timestamptz not null default now()
);

-- --------------------------------------------------------------------- admin
create table if not exists admin_usuarios (
  id          uuid primary key default gen_random_uuid(),
  email       text not null unique,
  senha_hash  text not null,
  trocar_senha boolean not null default true,
  criado_em   timestamptz not null default now()
);

create table if not exists sessoes_admin (
  id         uuid primary key default gen_random_uuid(),
  admin_id   uuid not null references admin_usuarios(id) on delete cascade,
  token_hash text not null unique,
  expira_em  timestamptz not null,
  criado_em  timestamptz not null default now()
);

-- Redefinição de senha do painel por link: token de uso único, expiração
-- curta; no banco fica apenas o hash (sha256) do token, nunca o token.
create table if not exists admin_redefinicoes_senha (
  id         uuid primary key default gen_random_uuid(),
  admin_id   uuid not null references admin_usuarios(id) on delete cascade,
  token_hash text not null unique,
  expira_em  timestamptz not null,
  usado_em   timestamptz,
  criado_em  timestamptz not null default now()
);
create index if not exists admin_redefinicoes_idx on admin_redefinicoes_senha(admin_id, criado_em desc);

-- ------------------------------------------------------------------ whatsapp
create table if not exists conversas_whatsapp (
  id          uuid primary key default gen_random_uuid(),
  telefone    text not null unique,
  estado      text not null default 'inicio',
  dados       jsonb not null default '{}'::jsonb,
  bot_pausado boolean not null default false,
  atualizado_em timestamptz not null default now()
);

-- ----------------------------------------------------------------- pagamentos
create table if not exists pagamentos (
  id             uuid primary key default gen_random_uuid(),
  agendamento_id uuid not null references agendamentos(id) on delete cascade,
  provedor       text not null check (provedor in ('simulado','sumup')),
  referencia     text,
  valor          numeric(12,2) not null check (valor >= 0),
  status         text not null default 'pendente'
                 check (status in ('pendente','pago','falhou','expirado')),
  pix_copia_cola text,
  qr_code        text,
  dados          jsonb not null default '{}'::jsonb,
  criado_em      timestamptz not null default now(),
  pago_em        timestamptz
);
create index if not exists pagamentos_agendamento_idx on pagamentos(agendamento_id, criado_em desc);

-- ---------------------------------------------------- seeds de configurações
insert into configuracoes (chave, valor) values
  ('nome_salao', 'Carol Sol'),
  ('expediente_seg_sex', '09:00-19:00'),
  ('expediente_sab', '09:00-16:00'),
  ('expediente_dom', 'fechado'),
  ('slot_min', '30'),
  ('antecedencia_min', '60'),
  ('horizonte_dias', '30'),
  ('avaliacao_preco', '40'),
  ('avaliacao_duracao_min', '15'),
  ('retorno_antecedencia_dias', '7'),
  ('google_avaliacao_url', ''),
  ('politica_cancelamento',
   'Cancelamento ou remarcação com pelo menos 24 horas de antecedência: o sinal vira crédito para o próximo agendamento. Com menos de 24 horas, ou falta sem aviso, o sinal é retido para cobrir o horário reservado. O valor da avaliação (R$ 40) é abatido do serviço quando você fecha o procedimento.')
on conflict (chave) do nothing;
