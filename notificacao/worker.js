// Carteiro das notificações do Juntto. Não usa nenhuma chave do Firebase:
// quem pede o aviso manda o próprio login, e as regras do banco valem para ele.
const PROJETO = 'juntto-b320b';
const SITE = 'https://lucaspaipal225-dotcom.github.io';
const JWKS = 'https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com';
const CORS = { 'Access-Control-Allow-Origin': SITE, 'Access-Control-Allow-Headers': 'content-type', 'Access-Control-Allow-Methods': 'GET,POST,OPTIONS' };

const b64 = b => btoa(String.fromCharCode(...new Uint8Array(b))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const un64 = t => Uint8Array.from(atob(t.replace(/-/g, '+').replace(/_/g, '/')), c => c.charCodeAt(0));
const txt = o => b64(new TextEncoder().encode(JSON.stringify(o)));
const ler = t => JSON.parse(new TextDecoder().decode(un64(t)));
const resp = (o, status = 200) => new Response(JSON.stringify(o), { status, headers: { 'content-type': 'application/json', ...CORS } });

// confere o login do Firebase e devolve o identificador da pessoa
async function quem(token) {
  try {
    const [h, p, a] = token.split('.');
    const cab = ler(h), d = ler(p), agora = Date.now() / 1000;
    if (cab.alg !== 'RS256' || d.aud !== PROJETO || d.iss !== 'https://securetoken.google.com/' + PROJETO || !d.sub || d.exp < agora) return null;
    const jwk = (await (await fetch(JWKS)).json()).keys.find(k => k.kid === cab.kid);
    if (!jwk) return null;
    const chave = await crypto.subtle.importKey('jwk', jwk, { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['verify']);
    return await crypto.subtle.verify('RSASSA-PKCS1-v1_5', chave, un64(a), new TextEncoder().encode(h + '.' + p)) ? d.sub : null;
  } catch (e) { return null; }
}

// só serviços de aviso conhecidos
function endereco(u) {
  try {
    const x = new URL(u);
    return x.protocol === 'https:' && /(^|\.)(fcm\.googleapis\.com|push\.services\.mozilla\.com|push\.apple\.com|notify\.windows\.com)$/.test(x.hostname);
  } catch (e) { return false; }
}

const doc = async (caminho, token) => {
  const r = await fetch(`https://firestore.googleapis.com/v1/projects/${PROJETO}/databases/(default)/documents/${caminho}`, { headers: { authorization: 'Bearer ' + token } });
  return r.ok ? (await r.json()).fields : null;
};

// quem pode receber: o amigo, ou os participantes do grupo
async function destinos(eu, dados) {
  if (typeof dados.grupo === 'string' && /^\w+$/.test(dados.grupo)) {
    const g = await doc('grupos/' + dados.grupo, dados.token);
    const m = g?.membros?.arrayValue?.values?.map(v => v.stringValue) || [];
    return m.includes(eu) ? m.filter(u => u !== eu) : [];
  }
  if (typeof dados.para === 'string' && /^\w+$/.test(dados.para)) {
    const a = await doc('amizades/' + [eu, dados.para].sort().join('_'), dados.token);
    return a?.status?.stringValue === 'aceita' ? [dados.para] : [];
  }
  return [];
}

export class Cofre {
  constructor(estado) { this.s = estado.storage; }

  async chaves() {
    let c = await this.s.get('vapid');
    if (!c) {
      const par = await crypto.subtle.generateKey({ name: 'ECDSA', namedCurve: 'P-256' }, true, ['sign', 'verify']);
      c = { privada: await crypto.subtle.exportKey('jwk', par.privateKey), publica: b64(await crypto.subtle.exportKey('raw', par.publicKey)) };
      await this.s.put('vapid', c);
    }
    return c;
  }

  // aviso sem conteúdo: a mensagem não passa por aqui
  async avisar(chave, ligacao) {
    // marca por pouco tempo que o toque é de ligação, para o celular escrever o aviso certo
    if (ligacao) await this.s.put('t:' + chave, Date.now() + 50000); else await this.s.delete('t:' + chave);
    const c = await this.chaves();
    const priv = await crypto.subtle.importKey('jwk', c.privada, { name: 'ECDSA', namedCurve: 'P-256' }, false, ['sign']);
    const url = await this.s.get(chave);
    const corpo = txt({ typ: 'JWT', alg: 'ES256' }) + '.' + txt({ aud: new URL(url).origin, exp: Math.floor(Date.now() / 1000) + 43200, sub: SITE });
    const assin = await crypto.subtle.sign({ name: 'ECDSA', hash: 'SHA-256' }, priv, new TextEncoder().encode(corpo));
    const r = await fetch(url, { method: 'POST', headers: { authorization: `vapid t=${corpo}.${b64(assin)}, k=${c.publica}`, ttl: ligacao ? '45' : '86400', urgency: 'high' } });
    if (r.status === 404 || r.status === 410) await this.s.delete(chave);
    return r.ok;
  }

  async fetch(req) {
    if (req.method === 'OPTIONS') return new Response(null, { headers: CORS });
    const rota = new URL(req.url).pathname;
    if (rota === '/chave') return resp({ chave: (await this.chaves()).publica });
    if (req.method !== 'POST') return resp({ ok: 'carteiro do Juntto no ar' });
    let dados;
    try { dados = await req.json(); } catch (e) { return resp({ erro: 'pedido inválido' }, 400); }
    // o celular que recebeu o toque pergunta se é ligação (só quem tem o endereço dele sabe perguntar)
    if (rota === '/tipo') {
      if (!endereco(dados.endpoint)) return resp({ erro: 'endereço inválido' }, 400);
      const marca = b64(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(dados.endpoint)));
      for (const k of (await this.s.list({ prefix: 'a:' })).keys())
        if (k.endsWith(':' + marca)) return resp({ ligacao: (await this.s.get('t:' + k)) > Date.now() });
      return resp({ ligacao: false });
    }
    const eu = await quem(String(dados.token || ''));
    if (!eu) return resp({ erro: 'entre na conta' }, 401);

    if (rota === '/registrar' || rota === '/sair') {
      if (!endereco(dados.endpoint)) return resp({ erro: 'endereço inválido' }, 400);
      const marca = b64(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(dados.endpoint)));
      // um aparelho pertence só à última conta que entrou nele
      const velhas = [...(await this.s.list({ prefix: 'a:' })).keys()].filter(k => k.endsWith(':' + marca));
      for (const k of velhas) await this.s.delete(k);
      if (rota === '/registrar') await this.s.put(`a:${eu}:${marca}`, dados.endpoint);
      return resp({ ok: true });
    }

    if (rota === '/avisar') {
      let enviados = 0;
      for (const u of (await destinos(eu, dados)).slice(0, 50))
        for (const k of [...(await this.s.list({ prefix: `a:${u}:` })).keys()])
          if (await this.avisar(k, dados.ligacao === true)) enviados++;
      return resp({ enviados });
    }
    return resp({ erro: 'não existe' }, 404);
  }
}

export default {
  fetch: (req, env) => env.COFRE.get(env.COFRE.idFromName('juntto')).fetch(req)
};
