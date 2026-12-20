/* CarolSol Novo — Minha área da cliente
   Login por código no WhatsApp, remarcar/cancelar, fichas, avaliação. */
(function () {
  "use strict";
  var CS = window.CS;

  document.getElementById("ano").textContent = new Date().getFullYear();
  CS.carregarConfigPublica().then(CS.atualizarLinksWhats);

  var estado = { telefone: "", me: null, remarcarAberto: null, notas: {} };

  /* ---------- Normalização ---------- */
  function nomeServico(ag) {
    if (!ag) return "Serviço";
    return ag.servico_nome || (ag.servico && ag.servico.nome) ||
      (ag.snapshot && ag.snapshot.servico && ag.snapshot.servico.nome) ||
      (ag.snapshot && ag.snapshot.nome) || "Serviço";
  }

  function normMe(raw) {
    var me = raw && typeof raw === "object" ? raw : {};
    var todos = CS.asArray(me.agendamentos);
    var futuros = CS.asArray(me.futuros || me.proximos || me.agendamentos_futuros);
    var historico = CS.asArray(me.historico || me.passados || me.agendamentos_passados);
    var agora = Date.now();
    if (!futuros.length && !historico.length && todos.length) {
      futuros = todos.filter(function (a) {
        return new Date(a.inicio).getTime() >= agora && a.status !== "cancelado" && a.status !== "concluido";
      });
      historico = todos.filter(function (a) { return futuros.indexOf(a) === -1; });
    }
    futuros.sort(function (a, b) { return String(a.inicio).localeCompare(String(b.inicio)); });
    historico.sort(function (a, b) { return String(b.inicio).localeCompare(String(a.inicio)); });
    return {
      cliente: me.cliente || { nome: me.nome, telefone: me.telefone },
      futuros: futuros,
      historico: historico,
      fichas: CS.asArray(me.fichas),
      retorno: me.retorno || me.lembrete_retorno || me.manutencao || null
    };
  }

  function fichaDoAgendamento(agId) {
    return estado.me.fichas.filter(function (f) { return String(f.agendamento_id) === String(agId); })[0] || null;
  }

  function statusEtiqueta(status) {
    var mapa = {
      confirmado: ["Confirmado", "etiqueta--ok"],
      aguardando_sinal: ["Aguardando sinal", "etiqueta--aviso"],
      concluido: ["Concluído", "etiqueta--ok"],
      cancelado: ["Cancelado", "etiqueta--erro"],
      remarcado: ["Remarcado", "etiqueta--aviso"]
    };
    var m = mapa[status] || [status || "—", ""];
    return '<span class="etiqueta ' + m[1] + '">' + CS.esc(m[0]) + "</span>";
  }

  /* ---------- Login ---------- */
  function mostrarLogin() {
    CS.$("#area-carregando").classList.add("oculto");
    CS.$("#area-cliente").classList.add("oculto");
    CS.$("#area-login").classList.remove("oculto");
  }

  function erroLogin(msg) {
    CS.$("#login-erro").innerHTML = msg ? CS.erroHTML(msg, false) : "";
  }

  var telEl = CS.$("#login-telefone");
  telEl.addEventListener("input", function () { telEl.value = CS.mascaraTelefone(telEl.value); });

  function enviarCodigo() {
    var tel = CS.telDigitos(telEl.value);
    if (tel.length !== 12 && tel.length !== 13) {
      erroLogin("Digite seu WhatsApp com DDD, por exemplo (14) 99999-9999.");
      telEl.focus();
      return;
    }
    estado.telefone = tel;
    erroLogin("");
    var btn = CS.$("#btn-enviar-codigo");
    btn.disabled = true; btn.textContent = "Enviando…";
    CS.api("/api/cliente/codigo", { method: "POST", body: { telefone: tel } }).then(function (resp) {
      btn.disabled = false; btn.textContent = "Receber código";
      CS.$("#login-etapa-telefone").classList.add("oculto");
      CS.$("#login-etapa-codigo").classList.remove("oculto");
      var aviso = CS.$("#codigo-teste-aviso");
      if (resp && resp.codigo_teste) {
        aviso.innerHTML = '<p class="aviso-teste">Ambiente de teste: seu código é <strong>' + CS.esc(resp.codigo_teste) + "</strong></p>";
        CS.$("#login-codigo").value = resp.codigo_teste;
      } else {
        aviso.innerHTML = '<p class="alerta alerta--info">Enviamos um código para o WhatsApp ' + CS.esc(CS.fmtTelefone(tel)) + ".</p>";
      }
      CS.$("#login-codigo").focus();
    }).catch(function (e) {
      btn.disabled = false; btn.textContent = "Receber código";
      erroLogin(e.message);
    });
  }

  function entrar() {
    var codigo = CS.$("#login-codigo").value.trim();
    if (!codigo) { erroLogin("Digite o código recebido."); return; }
    erroLogin("");
    var btn = CS.$("#btn-entrar");
    btn.disabled = true; btn.textContent = "Entrando…";
    CS.api("/api/cliente/entrar", { method: "POST", body: { telefone: estado.telefone, codigo: codigo } })
      .then(function () {
        btn.disabled = false; btn.textContent = "Entrar";
        carregarMe();
      })
      .catch(function (e) {
        btn.disabled = false; btn.textContent = "Entrar";
        erroLogin(e.message);
      });
  }

  CS.$("#btn-enviar-codigo").addEventListener("click", enviarCodigo);
  CS.$("#btn-entrar").addEventListener("click", entrar);
  CS.$("#btn-reenviar").addEventListener("click", enviarCodigo);
  CS.$("#btn-outro-numero").addEventListener("click", function () {
    CS.$("#login-etapa-codigo").classList.add("oculto");
    CS.$("#login-etapa-telefone").classList.remove("oculto");
    erroLogin("");
  });
  telEl.addEventListener("keydown", function (e) { if (e.key === "Enter") enviarCodigo(); });
  CS.$("#login-codigo").addEventListener("keydown", function (e) { if (e.key === "Enter") entrar(); });

  CS.$("#btn-sair").addEventListener("click", function () {
    CS.api("/api/cliente/sair", { method: "POST", body: {} }).catch(function () { return null; })
      .then(function () { estado.me = null; mostrarLogin(); });
  });

  /* ---------- Carregar dados ---------- */
  function carregarMe() {
    CS.$("#area-carregando").classList.remove("oculto");
    CS.api("/api/cliente/me").then(function (raw) {
      estado.me = normMe(raw);
      CS.$("#area-carregando").classList.add("oculto");
      CS.$("#area-login").classList.add("oculto");
      CS.$("#area-cliente").classList.remove("oculto");
      renderTudo();
    }).catch(function (e) {
      CS.$("#area-carregando").classList.add("oculto");
      if (e.status === 401) { mostrarLogin(); return; }
      CS.$("#area-login").classList.remove("oculto");
      erroLogin(e.message);
    });
  }

  function renderTudo() {
    var nome = estado.me.cliente && estado.me.cliente.nome;
    CS.$("#saudacao").textContent = nome ? "Olá, " + String(nome).split(" ")[0] + "!" : "Olá!";
    renderAvisoManutencao();
    renderProximos();
    renderAvaliacoesPendentes();
    renderHistorico();
  }

  /* ---------- Aviso de manutenção ---------- */
  function renderAvisoManutencao() {
    var el = CS.$("#aviso-manutencao");
    var r = estado.me.retorno;
    var servicoId = null, texto = "";
    if (r) {
      servicoId = r.servico_id || (r.servico && r.servico.id);
      var quando = r.vence_em || r.data || r.retorno_em;
      var dias = r.dias_restantes != null ? CS.num(r.dias_restantes) : null;
      texto = "Sua manutenção" + (r.servico_nome ? " de " + r.servico_nome : "") + " está vencendo" +
        (quando ? " — prazo até " + CS.fmtData(quando) : "") +
        (dias != null ? " (faltam " + dias + (dias === 1 ? " dia" : " dias") + ")" : "") +
        ". Agende agora para manter o cabelo bonito e a garantia em dia.";
    }
    if (!texto) { el.innerHTML = ""; return; }
    el.innerHTML = '<div class="alerta alerta--aviso" role="note"><strong>Manutenção vencendo.</strong> ' + CS.esc(texto) +
      '<p class="mt-2"><a class="btn btn--pequeno" href="/agendar' + (servicoId ? "?servico=" + encodeURIComponent(servicoId) : "") + '">Agendar manutenção</a></p></div>';
  }

  /* ---------- Próximos horários ---------- */
  function cardProximo(ag) {
    var sinal = ag.sinal_status === "aguardando"
      ? '<p class="alerta alerta--aviso">O sinal deste horário ainda não foi pago. <a href="#" data-whats data-whats-texto="Olá, Carol! Preciso pagar o sinal do meu horário.">Falar com a Carol</a></p>'
      : "";
    var remarcar = estado.remarcarAberto === String(ag.id)
      ? '<div class="resumo" id="remarcar-' + CS.esc(ag.id) + '"><h3>Escolha o novo horário</h3><div data-remarcar-conteudo>' + CS.carregandoHTML("Buscando dias…") + "</div></div>"
      : "";
    return '<article class="agendamento-card"><div class="agendamento-card__topo"><div>' +
      "<h3>" + CS.esc(nomeServico(ag)) + "</h3>" +
      '<p class="texto-suave">' + CS.esc(CS.fmtDataHora(ag.inicio)) + " · " + CS.fmtDur(ag.duracao_min) +
      (ag.preco_total != null ? " · " + CS.fmtBRL(ag.preco_total) : "") + "</p></div>" +
      statusEtiqueta(ag.status) + "</div>" + sinal +
      '<div class="agendamento-card__acoes">' +
      '<button type="button" class="btn btn--contorno" data-remarcar="' + CS.esc(ag.id) + '">Remarcar</button>' +
      '<button type="button" class="btn btn--perigo" data-cancelar="' + CS.esc(ag.id) + '">Cancelar</button>' +
      '<button type="button" class="btn btn--contorno" data-repetir="' + CS.esc(ag.id) + '">Repetir serviço</button>' +
      "</div>" + remarcar + "</article>";
  }

  function renderProximos() {
    var el = CS.$("#proximos");
    if (!estado.me.futuros.length) {
      el.innerHTML = '<div class="vazio">Você não tem horários marcados. <a href="/agendar">Agende agora</a> em 2 minutos.</div>';
      return;
    }
    el.innerHTML = estado.me.futuros.map(cardProximo).join("");
    CS.atualizarLinksWhats();

    CS.$$("[data-remarcar]", el).forEach(function (b) {
      b.addEventListener("click", function () {
        var id = b.getAttribute("data-remarcar");
        estado.remarcarAberto = estado.remarcarAberto === id ? null : id;
        renderProximos();
        if (estado.remarcarAberto) abrirRemarcar(id);
      });
    });
    CS.$$("[data-cancelar]", el).forEach(function (b) {
      b.addEventListener("click", function () { confirmarCancelamento(b); });
    });
    CS.$$("[data-repetir]", el).forEach(function (b) {
      b.addEventListener("click", function () { repetirServico({ agendamento_id: b.getAttribute("data-repetir") }); });
    });
  }

  function confirmarCancelamento(botao) {
    if (botao.getAttribute("data-confirmando")) {
      var id = botao.getAttribute("data-cancelar");
      botao.disabled = true;
      botao.textContent = "Cancelando…";
      CS.api("/api/cliente/cancelar", { method: "POST", body: { agendamento_id: id } })
        .then(function () { CS.toast("Horário cancelado."); carregarMe(); })
        .catch(function (e) { botao.disabled = false; botao.textContent = "Cancelar"; CS.toast(e.message, "erro"); });
      return;
    }
    botao.setAttribute("data-confirmando", "1");
    botao.textContent = "Confirmar cancelamento?";
    CS.toast("Cancelar com antecedência ajuda a Carol a oferecer o horário para outra cliente.");
    setTimeout(function () {
      if (botao.isConnected) { botao.removeAttribute("data-confirmando"); botao.textContent = "Cancelar"; }
    }, 6000);
  }

  function abrirRemarcar(id) {
    var ag = estado.me.futuros.filter(function (a) { return String(a.id) === String(id); })[0];
    var caixa = CS.$("#remarcar-" + id + " [data-remarcar-conteudo]");
    if (!ag || !caixa) return;

    var dias = [];
    for (var i = 0; i < 30; i++) {
      var iso = CS.hojeISO(i);
      if (CS.diaDaSemanaISO(iso) === 0) continue;
      dias.push(iso);
    }
    var dataSel = dias[0];

    function desenhar() {
      caixa.innerHTML = '<p class="grupo-rotulo">Dia</p><div class="chips chips--dias">' +
        dias.map(function (iso) {
          var d = new Date(iso + "T12:00:00-03:00");
          var sem = new Intl.DateTimeFormat("pt-BR", { timeZone: "America/Sao_Paulo", weekday: "short" }).format(d).replace(".", "");
          var dm = new Intl.DateTimeFormat("pt-BR", { timeZone: "America/Sao_Paulo", day: "2-digit", month: "short" }).format(d).replace(".", "");
          return '<button type="button" class="chip' + (iso === dataSel ? " selecionado" : "") + '" data-dia="' + iso + '">' + sem + "<small>" + dm + "</small></button>";
        }).join("") + '</div><div data-slots>' + CS.carregandoHTML("Buscando horários…") + "</div>";

      CS.$$("[data-dia]", caixa).forEach(function (b) {
        b.addEventListener("click", function () { dataSel = b.getAttribute("data-dia"); desenhar(); });
      });

      var url = "/api/horarios?servico_id=" + encodeURIComponent(ag.servico_id || "") +
        "&duracao_min=" + CS.num(ag.duracao_min || 60) + "&data=" + encodeURIComponent(dataSel);
      CS.api(url).then(function (raw) {
        var slotsEl = CS.$("[data-slots]", caixa);
        var slots = CS.normSlots(raw, dataSel);
        if (!slots.length) {
          slotsEl.innerHTML = '<div class="vazio">Sem horários livres neste dia.</div>';
          return;
        }
        slotsEl.innerHTML = '<div class="chips">' + slots.map(function (sl) {
          return sl.livre
            ? '<button type="button" class="chip" data-novo-inicio="' + CS.esc(sl.inicio) + '">' + CS.esc(sl.hora) + "</button>"
            : '<button type="button" class="chip chip--ocupado" disabled>' + CS.esc(sl.hora) + "<small>ocupado</small></button>";
        }).join("") + "</div>";
        CS.$$("[data-novo-inicio]", slotsEl).forEach(function (b) {
          b.addEventListener("click", function () {
            b.disabled = true;
            CS.api("/api/cliente/remarcar", {
              method: "POST",
              body: { agendamento_id: ag.id, novo_inicio: b.getAttribute("data-novo-inicio") }
            }).then(function () {
              CS.toast("Horário remarcado com sucesso!");
              estado.remarcarAberto = null;
              carregarMe();
            }).catch(function (e) {
              b.disabled = false;
              CS.toast(e.message, "erro");
            });
          });
        });
      }).catch(function (e) {
        CS.$("[data-slots]", caixa).innerHTML = CS.erroHTML(e.message, true);
        CS.ligarRetry(caixa, desenhar);
      });
    }
    desenhar();
  }

  /* ---------- Repetir serviço ---------- */
  function repetirServico(payload) {
    CS.api("/api/cliente/repetir", { method: "POST", body: payload })
      .then(function (resp) {
        var p = resp && (resp.prefill || resp.dados || resp);
        try { sessionStorage.setItem("cs_repetir", JSON.stringify(p)); } catch (e) { /* sem storage */ }
        window.location.href = "/agendar?repetir=1";
      })
      .catch(function (e) { CS.toast(e.message, "erro"); });
  }

  /* ---------- Histórico e fichas ---------- */
  function fotoFicha(f, tipo) {
    if (!f) return "";
    return tipo === "antes"
      ? (f.foto_antes_url || f.foto_antes || "")
      : (f.foto_depois_url || f.foto_depois || "");
  }

  function cardHistorico(ag) {
    var f = fichaDoAgendamento(ag.id);
    var html = '<article class="agendamento-card"><div class="agendamento-card__topo"><div>' +
      "<h3>" + CS.esc(nomeServico(ag)) + "</h3>" +
      '<p class="texto-suave">' + CS.esc(CS.fmtDataHora(ag.inicio)) +
      (ag.preco_total != null ? " · " + CS.fmtBRL(ag.preco_total) : "") + "</p></div>" +
      statusEtiqueta(ag.status) + "</div>";

    if (f) {
      var antes = fotoFicha(f, "antes"), depois = fotoFicha(f, "depois");
      if (antes || depois) {
        html += '<div class="ficha-fotos">' +
          (antes ? '<figure><img src="' + CS.esc(antes) + '" alt="Foto antes do atendimento" loading="lazy"><figcaption>Antes</figcaption></figure>' : "") +
          (depois ? '<figure><img src="' + CS.esc(depois) + '" alt="Foto depois do atendimento" loading="lazy"><figcaption>Depois</figcaption></figure>' : "") +
          "</div>";
      }
      var garantia = f.garantia_ate || f.garantia_fim;
      if (garantia) html += '<p><span class="etiqueta etiqueta--ok">Garantia até ' + CS.esc(CS.fmtData(garantia)) + "</span></p>";
      else if (f.garantia_dias) html += '<p><span class="etiqueta etiqueta--ok">Garantia de ' + CS.esc(f.garantia_dias) + " dias</span></p>";
      if (f.orientacoes) {
        html += '<div class="resumo"><h3>Orientações da Carol</h3><p style="white-space:pre-wrap;margin:0">' + CS.esc(f.orientacoes) + "</p></div>";
        var ciencia = f.ciencia_em || f.ciencia_registrada_em || (f.ciencia ? true : null);
        if (ciencia) {
          html += '<p class="alerta alerta--ok">Você confirmou que recebeu as orientações' +
            (f.ciencia_em ? " em " + CS.esc(CS.fmtData(f.ciencia_em)) : "") + ".</p>";
        } else {
          html += '<button type="button" class="btn btn--bloco" data-ciencia="' + CS.esc(f.id) + '">Confirmo que recebi as orientações</button>';
        }
      }
    }

    if (ag.status === "concluido") {
      html += '<div class="agendamento-card__acoes"><button type="button" class="btn btn--contorno" data-repetir-hist="' + CS.esc(ag.id) + '">Repetir este serviço</button></div>';
    }
    return html + "</article>";
  }

  function renderHistorico() {
    var el = CS.$("#historico");
    var concluidos = estado.me.historico;
    if (!concluidos.length && !estado.me.fichas.length) {
      el.innerHTML = '<div class="vazio">Seu histórico aparece aqui depois do primeiro atendimento.</div>';
      return;
    }
    el.innerHTML = concluidos.map(cardHistorico).join("");

    CS.$$("[data-ciencia]", el).forEach(function (b) {
      b.addEventListener("click", function () {
        b.disabled = true;
        CS.api("/api/cliente/ciencia", { method: "POST", body: { ficha_id: b.getAttribute("data-ciencia") } })
          .then(function () { CS.toast("Obrigada! Ciência registrada."); carregarMe(); })
          .catch(function (e) { b.disabled = false; CS.toast(e.message, "erro"); });
      });
    });
    CS.$$("[data-repetir-hist]", el).forEach(function (b) {
      b.addEventListener("click", function () {
        var ag = estado.me.historico.filter(function (a) { return String(a.id) === b.getAttribute("data-repetir-hist"); })[0];
        var f = ag ? fichaDoAgendamento(ag.id) : null;
        repetirServico(f ? { ficha_id: f.id } : { agendamento_id: b.getAttribute("data-repetir-hist") });
      });
    });
  }

  /* ---------- Avaliação pós-atendimento ---------- */
  function renderAvaliacoesPendentes() {
    var el = CS.$("#avaliacoes-pendentes");
    var pendentes = estado.me.historico.filter(function (a) {
      return a.status === "concluido" && !a.avaliacao_id && !a.avaliacao;
    });
    if (!pendentes.length) {
      el.innerHTML = '<div class="vazio">Nenhuma avaliação pendente. Depois do atendimento, conte para a Carol como ficou!</div>';
      return;
    }
    el.innerHTML = pendentes.map(function (ag) {
      var nota = estado.notas[ag.id] || 0;
      var estrelas = [1, 2, 3, 4, 5].map(function (n) {
        return '<button type="button" data-nota="' + ag.id + ":" + n + '" class="' + (n <= nota ? "marcada" : "") + '" aria-label="Nota ' + n + ' de 5">★</button>';
      }).join("");
      return '<article class="agendamento-card"><h3>Como ficou seu ' + CS.esc(nomeServico(ag)) + "?</h3>" +
        '<p class="texto-suave">' + CS.esc(CS.fmtData(ag.inicio)) + "</p>" +
        '<div class="estrelas-escolha" role="group" aria-label="Sua nota de 1 a 5">' + estrelas + "</div>" +
        '<div class="campo"><label for="comentario-' + CS.esc(ag.id) + '">Quer contar mais? (opcional)</label>' +
        '<textarea id="comentario-' + CS.esc(ag.id) + '" placeholder="Conte como foi o atendimento…"></textarea></div>' +
        '<div data-avaliacao-resultado="' + CS.esc(ag.id) + '"></div>' +
        '<button type="button" class="btn btn--bloco" data-enviar-avaliacao="' + CS.esc(ag.id) + '">Enviar avaliação</button></article>';
    }).join("");

    CS.$$("[data-nota]", el).forEach(function (b) {
      b.addEventListener("click", function () {
        var p = b.getAttribute("data-nota").split(":");
        estado.notas[p[0]] = Number(p[1]);
        CS.$$('[data-nota^="' + p[0] + ':"]', el).forEach(function (estrela) {
          var n = Number(estrela.getAttribute("data-nota").split(":")[1]);
          estrela.classList.toggle("marcada", n <= estado.notas[p[0]]);
        });
      });
    });
    CS.$$("[data-enviar-avaliacao]", el).forEach(function (b) {
      b.addEventListener("click", function () {
        var id = b.getAttribute("data-enviar-avaliacao");
        var nota = estado.notas[id] || 0;
        if (!nota) { CS.toast("Toque nas estrelas para dar sua nota.", "erro"); return; }
        var comentario = CS.$("#comentario-" + id).value.trim();
        b.disabled = true;
        CS.api("/api/cliente/avaliacao", {
          method: "POST",
          body: { agendamento_id: id, nota: nota, comentario: comentario }
        }).then(function () {
          var res = CS.$('[data-avaliacao-resultado="' + id + '"]');
          if (nota >= 4) {
            res.innerHTML = '<p class="alerta alerta--ok">Que bom que você amou! Sua avaliação ajuda outras clientes a conhecerem a Carol.</p>' +
              '<p><a class="btn btn--bloco" href="https://www.google.com/maps/search/?api=1&amp;query=Carol+Sol+Mega+Hair+Vila+Souto+Bauru" target="_blank" rel="noopener">Avaliar no Google</a></p>';
          } else {
            res.innerHTML = '<p class="alerta alerta--aviso">Obrigada pela sinceridade. A Carol vai falar com você para entender e resolver.</p>' +
              '<p><a class="btn btn--contorno btn--bloco" href="' + CS.esc(CS.whatsLink("Olá, Carol! Quero falar sobre meu último atendimento.")) + '" target="_blank" rel="noopener">Falar com a Carol no WhatsApp</a></p>';
          }
          b.remove();
          CS.toast("Avaliação enviada. Obrigada!");
        }).catch(function (e) {
          b.disabled = false;
          CS.toast(e.message, "erro");
        });
      });
    });
  }

  carregarMe();
})();
