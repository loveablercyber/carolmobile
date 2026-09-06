import { createHash, randomBytes } from 'node:crypto'
import { SignJWT, jwtVerify } from 'jose'
import { query, transaction } from './db.js'
import { appError } from './http.js'

const productionOrigins = new Set([
  'https://carolsol.com.br',
  'https://www.carolsol.com.br',
  'https://loja.carolsol.com.br',
  'https://academy.carolsol.com.br',
  'https://elo.carolsol.com.br',
  'https://agenda.carolsol.com.br',
])

function allowedOrigins() {
  const configured = String(process.env.SSO_ALLOWED_ORIGINS || '')
    .split(',')
    .map(value => value.trim())
    .filter(Boolean)
    .map(value => new URL(value).origin)
  return new Set([...productionOrigins, ...configured])
}

function codeHash(code) {
  return createHash('sha256').update(code).digest('hex')
}

const ssoKey = () => new TextEncoder().encode(String(process.env.SSO_SHARED_SECRET || '').trim())

export function requestPublicOrigin(req) {
  const forwardedHost = String(req.headers['x-forwarded-host'] || '').split(',')[0].trim()
  const forwardedProto = String(req.headers['x-forwarded-proto'] || '').split(',')[0].trim()
  const host = forwardedHost || String(req.headers.host || '').trim()
  const proto = forwardedProto || (process.env.NODE_ENV === 'production' ? 'https' : 'http')
  return new URL(`${proto}://${host}`).origin
}

export function safeReturnPath(value, fallback = '/') {
  const path = String(value || fallback).trim()
  return path.startsWith('/') && !path.startsWith('//') ? path.slice(0, 1000) : fallback
}

export async function issueSsoCode({ identityId, email, name, phone, role, targetOrigin, returnPath, sourceOrigin }) {
  const target = new URL(targetOrigin).origin
  if (!allowedOrigins().has(target)) throw appError('Destino de acesso não autorizado.', 400)
  const secret = String(process.env.SSO_SHARED_SECRET || '').trim()
  if (!secret) throw appError('SSO_SHARED_SECRET não configurado no ambiente.', 503)
  const code = await new SignJWT({ purpose: 'carolsol-sso', email, name, phone: phone || null, role: role || 'client', returnPath: safeReturnPath(returnPath), jti: randomBytes(16).toString('hex') })
    .setProtectedHeader({ alg: 'HS256' }).setIssuer(new URL(sourceOrigin || process.env.APP_URL || 'https://agenda.carolsol.com.br').origin)
    .setAudience(target).setSubject(identityId || '').setIssuedAt().setExpirationTime('60s').sign(ssoKey())
  return { code, target }
}

export async function consumeSsoCode({ code, targetOrigin }) {
  const target = new URL(targetOrigin).origin
  if (!allowedOrigins().has(target)) return null
  const secret = String(process.env.SSO_SHARED_SECRET || '').trim()
  if (!secret) return null
  try {
    const { payload } = await jwtVerify(code, ssoKey(), { algorithms: ['HS256'], audience: target })
    if (payload.purpose !== 'carolsol-sso' || typeof payload.email !== 'string' || typeof payload.jti !== 'string') return null
    const source = typeof payload.iss === 'string' ? payload.iss : ''
    if (!allowedOrigins().has(source)) return null
    const nonce = await query(`insert into public.sso_nonces(jti,source_origin,target_origin,expires_at) values($1,$2,$3,to_timestamp($4)) on conflict (jti) do nothing returning jti`, [payload.jti, source, target, Number(payload.exp || 0)])
    if (!nonce.rows[0]) return null
    const { rows } = await query(`select p.id,p.role,p.full_name,p.phone,p.avatar_url,p.account_status from auth.users u join public.profiles p on p.id=u.id where lower(u.email)=lower($1) or regexp_replace(coalesce(u.phone,''),'\\D','','g')=regexp_replace(coalesce($2,''),'\\D','','g') limit 1`, [payload.email, payload.phone || ''])
    let profile = rows[0]
    if (!profile) {
      const role = payload.role === 'admin' ? 'admin' : payload.role === 'professional' ? 'professional' : 'client'
      const created = await transaction(async client => {
        const inserted = await client.query(`insert into auth.users(email,phone,encrypted_password,email_confirmed_at,raw_user_meta_data) values(lower($1),nullif($2,''),$3,now(),$4::jsonb) on conflict (email) do update set phone=coalesce(auth.users.phone,excluded.phone) returning id,email,phone`, [payload.email, String(payload.phone || ''), randomBytes(24).toString('hex'), JSON.stringify({ name: payload.name || payload.email, sso_provisioned: true })])
        const u = inserted.rows[0]
        const p = await client.query(`insert into public.profiles(id,role,full_name,phone,account_status) values($1,$2,$3,$4,'active') on conflict(id) do update set full_name=coalesce(nullif(excluded.full_name,''),public.profiles.full_name), phone=coalesce(public.profiles.phone,excluded.phone), account_status='active' returning id,role,full_name,phone,account_status`, [u.id, role, payload.name || payload.email, payload.phone || null])
        return p.rows[0]
      })
      profile = created
    }
    if (!profile || ['blocked','anonymized','deleted'].includes(profile.account_status)) return null
    return { profile, returnPath: safeReturnPath(String(payload.returnPath || '/'), '/') }
  } catch { return null }
}
