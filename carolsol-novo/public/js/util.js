/* CarolSol Novo — utilidades compartilhadas (Fase 1)
   Formatação, cliente da API e normalização das respostas do servidor.
   Regra de ouro: o servidor é a fonte de preços — o front só exibe. */
(function () {
  "use strict";

  var WHATS_PADRAO = "5514998373935"; // (14) 99837-3935 — trocado por /api/config-publica quando existir
  var configPublica = null;

  /* ---------- Formatação ---------- */
  function fmtBRL(v) {
    var n = Number(v);
    if (!isFinite(n)) return "R$ —";
    return n.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
  }

  function fmtDur(min) {
    var m = Math.round(Number(min) || 0);
    if (m <= 0) return "—";
    if (m < 60) return m + " min";
    var h = Math.floor(m / 60), r = m % 60;
    return r ? h + "h" + String(r).padStart(2, "0") : h + "h";
  }

  function paraData(v) {
    if (!v) return null;
    var d = v instanceof Date ? v : new Date(v);
    return isNaN(d.getTime()) ? null : d;
  }

  var fmtDataLonga = new Intl.DateTimeFormat("pt-BR", {
    timeZone: "America/Sao_Paulo", weekday: "long", day: "numeric", month: "long"
  });
  var fmtDataCurta = new Intl.DateTimeFormat("pt-BR", {
    timeZone: "America/Sao_Paulo", weekday: "short", day: "2-digit", month: "short"
  });
  var fmtHoraFmt = new Intl.DateTimeFormat("pt-BR", {
    timeZone: "America/Sao_Paulo", hour: "2-digit", minute: "2-digit", hour12: false
  });

  function fmtData(v) { var d = paraData(v); return d ? fmtDataLonga.format(d) : "—"; }
  function fmtDataCurta(v) { var d = paraData(v); return d ? fmtDataCurta.format(d) : "—"; }
  function fmtHora(v) { var d = paraData(v); return d ? fmtHoraFmt.format(d) : "—"; }
  function fmtDataHora(v) { var d = paraData(v); return d ? fmtDataCurta.format(d) + " às " + fmtHoraFmt.format(d) : "—"; }

  /* Data local (America/Sao_Paulo) no formato YYYY-MM-DD */
  function hojeISO(deslocamentoDias) {
    var agora = new Date(Date.now() + (deslocamentoDias || 0) * 86400000);
    var partes = new Intl.DateTimeFormat("en-CA", {
      timeZone: "America/Sao_Paulo", year: "numeric", month: "2-digit", day: "2-digit"
    }).format(agora);
    return partes; // en-CA => YYYY-MM-DD
  }

  function diaDaSemanaISO(dataISO) {
    var p = String(dataISO).split("-").map(Number);
    return new Date(Date.UTC(p[0], p[1] - 1, p[2])).getUTCDay(); // 0 = domingo
  }

  function fmtTelefone(v) {
    var d = String(v || "").replace(/\D/g, "");
    if (d.startsWith("55") && d.length >= 12) d = d.slice(2);
    if (d.length === 11) return "(" + d.slice(0, 2) + ") " + d.slice(2, 7) + "-" + d.slice(7);
    if (d.length === 10) return "(" + d.slice(0, 2) + ") " + d.slice(2, 6) + "-" + d.slice(6);
    return v || "—";
  }

  function mascaraTelefone(v) {
    var d = String(v || "").replace(/\D/g, "");
    if (d.startsWith("55") && d.length > 11) d = d.slice(2);
    d = d.slice(0, 11);
    if (d.length <= 2) return d;
    if (d.length <= 6) return "(" + d.slice(0, 2) + ") " + d.slice(2);
    if (d.length <= 10) return "(" + d.slice(0, 2) + ") " + d.slice(2, 6) + "-" + d.slice(6);
    return "(" + d.slice(0, 2) + ") " + d.slice(2, 7) + "-" + d.slice(7);
  }

  function telDigitos(v) {
    var d = String(v || "").replace(/\D/g, "");
    if (d.length === 10 || d.length === 11) d = "55" + d;
    return d;
  }

  function esc(v) {
    return String(v == null ? "" : v)
      .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;").replace(/'/g, "&#39;");
  }

  function $(sel, raiz) { return (raiz || document).querySelector(sel); }
  function $$(sel, raiz) { return Array.prototype.slice.call((raiz || document).querySelectorAll(sel)); }

  function query(nome) {
    return new URLSearchParams(window.location.search).get(nome);
  }

  /* ---------- API ---------- */
  function mensagemErro(corpo, status) {
    if (corpo && typeof corpo === "object") {
      var m = corpo.erro || corpo.mensagem || corpo.message || corpo.detail;
      if (typeof m === "string" && m.trim()) return m;
      if (Array.isArray(corpo.erros) && corpo.erros.length) return corpo.erros.join(" ");
    }
    if (status === 401) return "Sua sessão expirou. Entre novamente.";
    if (status === 404) return "Não encontramos o que você procura.";
    if (status === 409) return "Esse horário acabou de ser ocupado. Escolha outro, por favor.";
    if (status >= 500) return "Algo deu errado no servidor. Tente novamente em instantes.";
    return "Não foi possível concluir. Verifique os dados e tente novamente.";
  }

  function api(caminho, opcoes) {
    opcoes = opcoes || {};
    var init = {
      method: opcoes.method || "GET",
      credentials: "same-origin",
      headers: { "Accept": "application/json" }
    };
    if (opcoes.body !== undefined) {
      init.headers["Content-Type"] = "application/json";
      init.body = JSON.stringify(opcoes.body);
    }
    return fetch(caminho, init).then(function (resp) {
      return resp.text().then(function (texto) {
        var corpo = null;
        if (texto) { try { corpo = JSON.parse(texto); } catch (e) { corpo = null; } }
        if (!resp.ok) {
          var erro = new Error(mensagemErro(corpo, resp.status));
          erro.status = resp.status;
          erro.corpo = corpo;
          throw erro;
        }
        return corpo;
      });
    }, function () {
      throw new Error("Sem conexão com o servidor. Verifique sua internet e tente novamente.");
    });
  }

  function asArray(v) {
    if (Array.isArray(v)) return v;
    if (v && typeof v === "object") {
      var chaves = ["items", "itens", "dados", "data", "resultados", "lista"];
      for (var i = 0; i < chaves.length; i++) {
        if (Array.isArray(v[chaves[i]])) return v[chaves[i]];
      }
    }
    return [];
  }

  /* ---------- Config pública / WhatsApp ---------- */
  function carregarConfigPublica() {
    if (configPublica) return Promise.resolve(configPublica);
    return api("/api/config-publica").then(function (c) {
      configPublica = c || {};
      return configPublica;
    }).catch(function () {
      configPublica = {};
      return configPublica;
    });
  }

  function whatsNumero() {
    var n = configPublica && (configPublica.whatsapp_oficial || configPublica.whatsapp || configPublica.whatsapp_numero);
    var d = n ? telDigitos(n) : WHATS_PADRAO;
    return d.length >= 12 ? d : WHATS_PADRAO;
  }

  function whatsLink(texto) {
    var base = "https://wa.me/" + whatsNumero();
    return texto ? base + "?text=" + encodeURIComponent(texto) : base;
  }

  function modoPagamento() {
    if (!configPublica) return null;
    return configPublica.payments_mode || configPublica.modo_pagamento || configPublica.pagamentos_modo || null;
  }

  function atualizarLinksWhats() {
    $$("[data-whats]").forEach(function (a) {
      a.setAttribute("href", whatsLink(a.getAttribute("data-whats-texto") || ""));
    });
    $$("[data-whats-numero]").forEach(function (el) {
      el.textContent = fmtTelefone(whatsNumero());
    });
  }

  /* ---------- Normalização do catálogo ---------- */
  function num(v) { var n = Number(v); return isFinite(n) ? n : 0; }
  function bool(v) { return v === true || v === 1 || v === "true" || v === "t"; }

  function normAjuste(a) {
    var dur = a.duracao_min != null ? a.duracao_min : a.duracao;
    return {
      id: a.id,
      rotulo: a.rotulo || a.nome || a.descricao || "",
      preco: num(a.preco != null ? a.preco : a.valor),
      /* null = mantém a duração base (o servidor substitui só quando há valor) */
      duracao_min: dur == null ? null : num(dur),
      ordem: num(a.ordem)
    };
  }

  function normOpcional(o) {
    return {
      id: o.id,
      nome: o.nome || "",
      descricao: o.descricao || "",
      preco: num(o.preco != null ? o.preco : o.valor),
      duracao_min: num(o.duracao_min != null ? o.duracao_min : o.duracao),
      ajustes: asArray(o.ajustes).map(normAjuste).sort(function (x, y) { return x.ordem - y.ordem; }),
      ativo: o.ativo == null ? true : bool(o.ativo)
    };
  }

  function normGrade(g) {
    return {
      comprimento: String(g.comprimento != null ? g.comprimento : ""),
      gramas: num(g.gramas),
      preco: num(g.preco)
    };
  }

  function normServico(s) {
    var grade = asArray(s.grade || s.grade_precos).map(normGrade).filter(function (g) { return g.preco > 0; });
    var ajustes = asArray(s.ajustes).map(normAjuste).sort(function (x, y) { return x.ordem - y.ordem; });
    var opcionais = asArray(s.opcionais).map(normOpcional);
    var serv = {
      id: s.id,
      categoria_id: s.categoria_id,
      nome: s.nome || "",
      descricao: s.descricao || "",
      foto_url: s.foto_url || s.foto || "",
      preco_base: s.preco_base == null ? null : num(s.preco_base),
      preco_tipo: s.preco_tipo || "fixo",
      duracao_min: num(s.duracao_min != null ? s.duracao_min : s.duracao) || 60,
      sinal_tipo: s.sinal_tipo || "nenhum",
      sinal_valor: num(s.sinal_valor),
      precisa_avaliacao: bool(s.precisa_avaliacao),
      retorno_dias: s.retorno_dias == null ? null : num(s.retorno_dias),
      garantia_dias: s.garantia_dias == null ? null : num(s.garantia_dias),
      mostrar_site: s.mostrar_site == null ? true : bool(s.mostrar_site),
      mostrar_whatsapp: s.mostrar_whatsapp == null ? true : bool(s.mostrar_whatsapp),
      ativo: s.ativo == null ? true : bool(s.ativo),
      ordem: num(s.ordem),
      grade: grade,
      ajustes: ajustes,
      opcionais: opcionais,
      bruto: s
    };
    serv.tipo_preco = grade.length ? "grade" : (ajustes.length ? "ajustes" : "fixo");
    serv.preco_a_partir_de = precoAPartirDe(serv);
    return serv;
  }

  function precoAPartirDe(serv) {
    var precos = [];
    serv.grade.forEach(function (g) { precos.push(g.preco); });
    serv.ajustes.forEach(function (a) { precos.push(a.preco); });
    if (serv.preco_base != null && serv.preco_base > 0) precos.push(serv.preco_base);
    return precos.length ? Math.min.apply(null, precos) : null;
  }

  function normCatalogo(raw) {
    var categorias = [];
    var servicosSolto = [];
    if (raw && typeof raw === "object") {
      categorias = asArray(raw.categorias || raw);
      servicosSolto = asArray(raw.servicos);
    }
    var cats = categorias.map(function (c) {
      return {
        id: c.id,
        nome: c.nome || "",
        descricao: c.descricao || "",
        foto_url: c.foto_url || c.foto || "",
        ordem: num(c.ordem),
        servicos: asArray(c.servicos).map(normServico)
      };
    });
    if (servicosSolto.length) {
      var porCat = {};
      servicosSolto.map(normServico).forEach(function (s) {
        (porCat[s.categoria_id] = porCat[s.categoria_id] || []).push(s);
      });
      cats.forEach(function (c) {
        if (porCat[c.id] && porCat[c.id].length && !c.servicos.length) c.servicos = porCat[c.id];
      });
      var semCat = servicosSolto.map(normServico).filter(function (s) {
        return !cats.some(function (c) { return String(c.id) === String(s.categoria_id); });
      });
      if (semCat.length) cats.push({ id: "outros", nome: "Outros serviços", descricao: "", foto_url: "", ordem: 999, servicos: semCat });
    }
    cats.sort(function (a, b) { return a.ordem - b.ordem; });
    cats.forEach(function (c) { c.servicos.sort(function (a, b) { return a.ordem - b.ordem; }); });
    return { categorias: cats };
  }

  function carregarCatalogo() {
    return api("/api/catalogo").then(normCatalogo);
  }

  /* ---------- Slots de horário ---------- */
  /* Aceita: ["09:00",...] · [{inicio, livre}] · {slots:[...]} · {horarios:[...]} */
  function normSlots(raw, dataISO) {
    var lista = asArray(raw) || [];
    if (raw && !Array.isArray(raw)) {
      lista = asArray(raw.slots || raw.horarios || raw.disponiveis || raw);
    }
    return lista.map(function (item) {
      if (typeof item === "string") {
        var iso = item.length <= 5 ? dataISO + "T" + item + ":00-03:00" : item;
        return { inicio: iso, hora: fmtHora(iso), livre: true };
      }
      var ini = item.inicio || item.horario || item.hora || item.slot;
      var iso2 = ini && String(ini).length <= 5 ? dataISO + "T" + ini + ":00-03:00" : ini;
      var livre = item.livre != null ? bool(item.livre)
        : item.disponivel != null ? bool(item.disponivel)
        : item.ocupado != null ? !bool(item.ocupado) : true;
      return { inicio: iso2, hora: fmtHora(iso2), livre: livre };
    }).filter(function (s) { return s.inicio; })
      .sort(function (a, b) { return String(a.inicio).localeCompare(String(b.inicio)); });
  }

  /* ---------- Feedback ---------- */
  var toastTimer = null;
  function toast(msg, tipo) {
    var antigo = $(".toast");
    if (antigo) antigo.remove();
    var t = document.createElement("div");
    t.className = "toast" + (tipo === "erro" ? " toast--erro" : "");
    t.setAttribute("role", "status");
    t.textContent = msg;
    document.body.appendChild(t);
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { t.remove(); }, 4200);
  }

  function carregandoHTML(texto) {
    return '<div class="carregando"><span class="girando" aria-hidden="true"></span><span>' + esc(texto || "Carregando…") + "</span></div>";
  }

  function erroHTML(msg, comRetry) {
    return '<div class="alerta alerta--erro" role="alert">' + esc(msg) + "</div>" +
      (comRetry ? '<button type="button" class="btn btn--contorno" data-retry>Tentar de novo</button>' : "");
  }

  function ligarRetry(raiz, fn) {
    var b = $("[data-retry]", raiz);
    if (b) b.addEventListener("click", fn);
  }

  /* ---------- Alturas dos elementos fixos ----------
     Mede a altura real do cabeçalho fixo e da barra de total e grava em
     --topo-altura / --barra-altura. O CSS usa essas variáveis para o
     scroll-padding (títulos nunca escondidos atrás do topo), o respiro
     inferior do conteúdo e a posição do botão flutuante de WhatsApp. */
  function medirFixos() {
    var raiz = document.documentElement;
    /* getBoundingClientRect devolve a altura fracionária real (offsetHeight
       arredonda e podia deixar o botão de WhatsApp 1px sobre a barra). */
    var topo = $(".topo");
    if (topo) {
      var alturaTopo = topo.getBoundingClientRect().height;
      if (alturaTopo > 0) raiz.style.setProperty("--topo-altura", alturaTopo.toFixed(2) + "px");
    }
    var barra = $("#barra-total");
    if (barra && !barra.classList.contains("oculto")) {
      var alturaBarra = barra.getBoundingClientRect().height;
      if (alturaBarra > 0) raiz.style.setProperty("--barra-altura", alturaBarra.toFixed(2) + "px");
    }
  }

  function vigiarFixos() {
    medirFixos();
    if (window.ResizeObserver) {
      var observador = new ResizeObserver(function () { medirFixos(); });
      var topo = $(".topo");
      if (topo) observador.observe(topo);
      var barra = $("#barra-total");
      if (barra) observador.observe(barra);
    }
    window.addEventListener("resize", medirFixos);
    window.addEventListener("orientationchange", medirFixos);
    window.addEventListener("load", medirFixos);
    /* A barra de endereço do celular muda a viewport visual ao rolar. */
    if (window.visualViewport) window.visualViewport.addEventListener("resize", medirFixos);
    if (document.fonts && document.fonts.ready) document.fonts.ready.then(medirFixos);
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", vigiarFixos);
  } else {
    vigiarFixos();
  }

  /* Sinal (apenas exibição — o servidor confirma o valor real) */
  function sinalExibicao(serv, total) {
    if (!serv) return 0;
    if (serv.precisa_avaliacao) return 40;
    if (serv.sinal_tipo === "fixo") return serv.sinal_valor;
    if (serv.sinal_tipo === "percentual") return Math.round(total * serv.sinal_valor) / 100;
    return 0;
  }

  window.CS = {
    fmtBRL: fmtBRL, fmtDur: fmtDur, fmtData: fmtData, fmtDataCurta: fmtDataCurta,
    fmtHora: fmtHora, fmtDataHora: fmtDataHora, fmtTelefone: fmtTelefone,
    mascaraTelefone: mascaraTelefone, telDigitos: telDigitos,
    hojeISO: hojeISO, diaDaSemanaISO: diaDaSemanaISO,
    esc: esc, $: $, $$: $$, query: query,
    api: api, asArray: asArray,
    carregarConfigPublica: carregarConfigPublica, whatsNumero: whatsNumero,
    whatsLink: whatsLink, modoPagamento: modoPagamento, atualizarLinksWhats: atualizarLinksWhats,
    carregarCatalogo: carregarCatalogo, normCatalogo: normCatalogo,
    normServico: normServico, normOpcional: normOpcional, normAjuste: normAjuste,
    normSlots: normSlots, sinalExibicao: sinalExibicao,
    toast: toast, carregandoHTML: carregandoHTML, erroHTML: erroHTML, ligarRetry: ligarRetry,
    medirFixos: medirFixos,
    num: num, bool: bool
  };
})();
