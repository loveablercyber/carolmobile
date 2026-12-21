/* CarolSol Novo — Agendamento em 6 passos
   Categoria → Serviço → Ajustes + Opcionais → Horário → Dados → Confirmação
   O front envia IDs; o servidor valida e devolve o preço final. */
(function () {
  "use strict";
  var CS = window.CS;

  document.getElementById("ano").textContent = new Date().getFullYear();
  CS.carregarConfigPublica().then(CS.atualizarLinksWhats);

  var NOMES_PASSOS = ["Categoria", "Serviço", "Ajustes e opcionais", "Horário", "Seus dados", "Confirmação"];
  var AVALIACAO_VALOR = 40;
  var AVALIACAO_MIN = 15;

  var estado = {
    passo: 1,
    catalogo: null,
    categoriaId: null,
    servico: null,
    comprimento: null,
    gramas: null,
    ajusteId: null,
    opcionais: {}, /* id -> {ajusteId} */
    dataISO: null,
    inicio: null,
    nome: "",
    telefone: "",
    agendamento: null,
    sinalInfo: null,
    enviando: false,
    pixAberto: false,
    beneficio: "auto", /* auto | assinatura | pacote | nenhum */
    beneficiosInfo: null,
    cotacaoBeneficio: null,
    recomendados: null,
    pedidoProdutos: null,
    esperaPeriodo: "qualquer"
  };

  var elConteudo = CS.$("#conteudo-passo");
  var btnVoltar = CS.$("#btn-voltar");
  var btnContinuar = CS.$("#btn-continuar");

  /* ---------- Preço/tempo de exibição (o servidor confirma) ---------- */
  function precoBaseSel() {
    var s = estado.servico;
    if (!s) return null;
    if (s.tipo_preco === "grade") {
      if (!estado.comprimento || estado.gramas == null) return null;
      var g = s.grade.filter(function (x) {
        return x.comprimento === estado.comprimento && x.gramas === estado.gramas;
      })[0];
      return g ? g.preco : null;
    }
    if (s.tipo_preco === "ajustes") {
      if (estado.ajusteId == null) return null;
      var a = s.ajustes.filter(function (x) { return String(x.id) === String(estado.ajusteId); })[0];
      return a ? a.preco : null;
    }
    return s.preco_base;
  }

  function ajusteServicoSel() {
    var s = estado.servico;
    if (!s || s.tipo_preco !== "ajustes" || estado.ajusteId == null) return null;
    return s.ajustes.filter(function (x) { return String(x.id) === String(estado.ajusteId); })[0] || null;
  }

  function opcionaisSelecionados() {
    var s = estado.servico;
    if (!s) return [];
    return s.opcionais.filter(function (o) { return estado.opcionais[o.id]; }).map(function (o) {
      var sel = estado.opcionais[o.id];
      var aj = null;
      if (sel && sel.ajusteId != null) {
        aj = o.ajustes.filter(function (x) { return String(x.id) === String(sel.ajusteId); })[0] || null;
      }
      /* Igual ao servidor (server/precos.js): o ajuste do opcional SUBSTITUI
         preço e duração base — nunca soma por cima. */
      return {
        opcional: o,
        ajuste: aj,
        preco: aj ? aj.preco : o.preco,
        duracao: aj ? (aj.duracao_min || 0) : o.duracao_min
      };
    });
  }

  function calculo() {
    var s = estado.servico;
    if (!s) return { total: null, duracao: 0, completo: false };
    var base = precoBaseSel();
    var ops = opcionaisSelecionados();
    var totalOps = ops.reduce(function (acc, x) { return acc + x.preco; }, 0);
    var aj = ajusteServicoSel();
    /* Ajuste do serviço com duração própria SUBSTITUI a duração base. */
    var duracaoBase = aj && aj.duracao_min != null ? aj.duracao_min : s.duracao_min;
    var duracao = duracaoBase + ops.reduce(function (acc, x) { return acc + x.duracao; }, 0);
    var completo = (base != null || s.tipo_preco === "fixo") && ops.every(function (x) {
      return !x.opcional.ajustes.length || x.ajuste;
    });
    return {
      total: base == null ? null : base + totalOps,
      base: base,
      duracao: duracao,
      completo: completo,
      ops: ops
    };
  }

  function duracaoParaHorarios() {
    if (estado.servico && estado.servico.precisa_avaliacao) return AVALIACAO_MIN;
    return calculo().duracao;
  }

  /* ---------- Barra de total + progresso ---------- */
  function atualizarBarra() {
    var barra = CS.$("#barra-total");
    if (estado.passo === 6) { barra.classList.add("oculto"); document.body.classList.remove("com-barra"); return; }
    barra.classList.remove("oculto");
    document.body.classList.add("com-barra");

    var rotulo = CS.$("#barra-rotulo"), valor = CS.$("#barra-valor"), tempo = CS.$("#barra-tempo");
    var s = estado.servico;
    if (!s) {
      rotulo.textContent = "Total";
      valor.textContent = "—";
      tempo.textContent = "Escolha um serviço para ver o total";
    } else if (s.precisa_avaliacao) {
      var c = calculo();
      rotulo.textContent = "Avaliação (abatida do serviço)";
      valor.textContent = CS.fmtBRL(AVALIACAO_VALOR);
      tempo.textContent = CS.fmtDur(AVALIACAO_MIN) + " de avaliação" +
        (c.total != null ? " · serviço estimado: " + CS.fmtBRL(c.total) : "");
    } else {
      var cc = calculo();
      rotulo.textContent = "Total";
      valor.textContent = cc.total != null ? CS.fmtBRL(cc.total)
        : (s.preco_a_partir_de != null ? "a partir de " + CS.fmtBRL(s.preco_a_partir_de) : "—");
      tempo.textContent = "Tempo estimado: " + CS.fmtDur(cc.duracao) + " · valor confirmado ao finalizar";
    }

    btnVoltar.classList.toggle("oculto", estado.passo === 1);
    btnContinuar.classList.toggle("oculto", estado.pixAberto && estado.passo === 5);
    btnContinuar.textContent = estado.passo === 5 ? "Confirmar agendamento" : "Continuar";
    btnContinuar.disabled = estado.enviando || !passoValido(estado.passo);
    /* A altura da barra muda com o texto/botões — remede para o respiro
       inferior e o botão de WhatsApp acompanharem a altura real. */
    if (CS.medirFixos) requestAnimationFrame(CS.medirFixos);
  }

  function atualizarProgresso() {
    CS.$("#progresso-texto").textContent = "Passo " + estado.passo + " de 6 — " + NOMES_PASSOS[estado.passo - 1];
    CS.$("#progresso-barra").style.width = (estado.passo / 6 * 100) + "%";
    CS.$("#progresso-trilha").setAttribute("aria-valuenow", estado.passo);
    CS.$("#progresso-passos").innerHTML = NOMES_PASSOS.map(function (n, i) {
      var cls = i + 1 === estado.passo ? "atual" : (i + 1 < estado.passo ? "feito" : "");
      return '<span class="' + cls + '">' + (i + 1) + ". " + CS.esc(n) + "</span>";
    }).join("");
  }

  function passoValido(p) {
    if (p === 1) return estado.categoriaId != null;
    if (p === 2) return !!estado.servico;
    if (p === 3) return calculo().completo;
    if (p === 4) return !!estado.inicio;
    if (p === 5) {
      var tel = CS.telDigitos(estado.telefone);
      return estado.nome.trim().length >= 2 && (tel.length === 12 || tel.length === 13);
    }
    return true;
  }

  function irPara(passo) {
    estado.passo = passo;
    if (passo !== 5) estado.pixAberto = false;
    atualizarProgresso();
    renderPasso();
    atualizarBarra();
    window.scrollTo({ top: 0, behavior: "smooth" });
    var h = CS.$("h2", elConteudo);
    if (h) { h.setAttribute("tabindex", "-1"); h.focus({ preventScroll: true }); }
  }

  /* ---------- Passo 1: Categoria ---------- */
  function renderPasso1() {
    var cats = estado.catalogo.categorias.filter(function (c) { return c.servicos.length; });
    elConteudo.innerHTML =
      '<section class="painel-passo"><h2>Qual serviço você procura?</h2>' +
      '<p class="passo-sub">Toque em uma categoria para continuar.</p>' +
      (cats.length
        ? '<div class="categorias">' + cats.map(function (c) {
            return '<button type="button" class="categoria-card" data-categoria="' + CS.esc(c.id) + '">' +
              "<strong>" + CS.esc(c.nome) + "</strong>" +
              "<span>" + (c.descricao ? CS.esc(c.descricao) : c.servicos.length + (c.servicos.length === 1 ? " serviço" : " serviços")) + "</span>" +
              '<span class="etiqueta">Escolher</span></button>';
          }).join("") + "</div>"
        : '<div class="vazio">Nenhum serviço publicado no momento. Chame a Carol no WhatsApp para agendar.</div>') +
      "</section>";

    CS.$$("[data-categoria]", elConteudo).forEach(function (b) {
      b.addEventListener("click", function () {
        estado.categoriaId = b.getAttribute("data-categoria");
        estado.servico = null;
        limparSelecoesServico();
        irPara(2);
      });
    });
  }

  function limparSelecoesServico() {
    estado.comprimento = null;
    estado.gramas = null;
    estado.ajusteId = null;
    estado.opcionais = {};
    estado.inicio = null;
    estado.dataISO = null;
  }

  /* ---------- Passo 2: Serviço ---------- */
  function renderPasso2() {
    var cat = estado.catalogo.categorias.filter(function (c) {
      return String(c.id) === String(estado.categoriaId);
    })[0];
    var servicos = cat ? cat.servicos : [];
    elConteudo.innerHTML =
      '<section class="painel-passo"><h2>Escolha o serviço</h2>' +
      '<p class="passo-sub">' + (cat ? CS.esc(cat.nome) + " — " : "") + "toque em um serviço para ver as opções e o preço.</p>" +
      (servicos.length
        ? '<div class="grade-cards">' + servicos.map(function (s) {
            var foto = s.foto_url
              ? '<div class="card__foto"><img src="' + CS.esc(s.foto_url) + '" alt="' + CS.esc(s.nome) + '" loading="lazy"></div>'
              : '<div class="card__foto" aria-hidden="true"></div>';
            return '<article class="card">' + foto + "<h3>" + CS.esc(s.nome) + "</h3>" +
              (s.descricao ? '<p class="texto-suave">' + CS.esc(s.descricao) + "</p>" : "") +
              (s.preco_a_partir_de != null ? '<p class="card__preco"><small>a partir de</small> ' + CS.fmtBRL(s.preco_a_partir_de) + "</p>" : "") +
              '<div class="card__meta"><span>⏱ ' + CS.fmtDur(s.duracao_min) + "</span>" +
              (s.precisa_avaliacao ? '<span class="etiqueta etiqueta--aviso">Precisa de avaliação</span>' : "") + "</div>" +
              '<button type="button" class="btn btn--bloco" data-servico="' + CS.esc(s.id) + '">Escolher este</button></article>';
          }).join("") + "</div>"
        : '<div class="vazio">Nenhum serviço nesta categoria no momento.</div>') +
      "</section>";

    CS.$$("[data-servico]", elConteudo).forEach(function (b) {
      b.addEventListener("click", function () {
        selecionarServico(b.getAttribute("data-servico"));
        irPara(3);
      });
    });
  }

  function selecionarServico(id) {
    var achado = null;
    estado.catalogo.categorias.forEach(function (c) {
      c.servicos.forEach(function (s) {
        if (String(s.id) === String(id)) { achado = s; estado.categoriaId = c.id; }
      });
    });
    estado.servico = achado;
    limparSelecoesServico();
    return achado;
  }

  /* ---------- Passo 3: Ajustes + Opcionais ---------- */
  function renderPasso3() {
    var s = estado.servico;
    if (!s) { irPara(1); return; }
    var html = '<section class="painel-passo"><h2>' + CS.esc(s.nome) + "</h2>" +
      '<p class="passo-sub">Monte do seu jeito — o total e o tempo atualizam na barra abaixo.</p>';

    if (s.precisa_avaliacao) {
      html += '<div class="alerta alerta--aviso" role="note"><strong>Este serviço precisa de avaliação antes.</strong> ' +
        "Você agenda primeiro uma avaliação de " + CS.fmtDur(AVALIACAO_MIN) + " com a Carol (" + CS.fmtBRL(AVALIACAO_VALOR) +
        ", abatidos do valor do serviço). Nela, ela confirma a técnica e o material ideais para o seu cabelo e libera o agendamento final. " +
        "Mesmo assim, já escolha suas preferências abaixo para ela se preparar.</div>";
    }

    if (s.tipo_preco === "grade") {
      var comprimentos = [];
      s.grade.forEach(function (g) { if (comprimentos.indexOf(g.comprimento) === -1) comprimentos.push(g.comprimento); });
      html += '<p class="grupo-rotulo" id="rot-comprimento">Comprimento</p><div class="chips" role="group" aria-labelledby="rot-comprimento">' +
        comprimentos.map(function (comp) {
          var sel = estado.comprimento === comp;
          return '<button type="button" class="chip' + (sel ? " selecionado" : "") + '" data-comprimento="' + CS.esc(comp) + '" aria-pressed="' + sel + '">' + CS.esc(comp) + "</button>";
        }).join("") + "</div>";

      if (estado.comprimento) {
        var opcoes = s.grade.filter(function (g) { return g.comprimento === estado.comprimento; })
          .sort(function (a, b) { return a.gramas - b.gramas; });
        html += '<p class="grupo-rotulo" id="rot-gramas">Quantidade de cabelo</p><div class="chips" role="group" aria-labelledby="rot-gramas">' +
          opcoes.map(function (g) {
            var sel = estado.gramas === g.gramas;
            return '<button type="button" class="chip' + (sel ? " selecionado" : "") + '" data-gramas="' + g.gramas + '" aria-pressed="' + sel + '">' +
              g.gramas + " g<small>" + CS.fmtBRL(g.preco) + "</small></button>";
          }).join("") + "</div>";
      } else {
        html += '<p class="texto-suave">Escolha o comprimento para ver as quantidades e os preços.</p>';
      }
    } else if (s.tipo_preco === "ajustes") {
      html += '<p class="grupo-rotulo" id="rot-ajustes">Escolha a opção</p><div class="chips" role="group" aria-labelledby="rot-ajustes">' +
        s.ajustes.map(function (a) {
          var sel = String(estado.ajusteId) === String(a.id);
          return '<button type="button" class="chip' + (sel ? " selecionado" : "") + '" data-ajuste="' + CS.esc(a.id) + '" aria-pressed="' + sel + '">' +
            CS.esc(a.rotulo) + "<small>" + CS.fmtBRL(a.preco) + (a.duracao_min ? " · " + CS.fmtDur(a.duracao_min) : "") + "</small></button>";
        }).join("") + "</div>";
    } else {
      html += '<div class="resumo"><dl><dt>Preço do serviço</dt><dd>' +
        (s.preco_base != null ? (s.preco_tipo === "a_partir_de" ? "a partir de " : "") + CS.fmtBRL(s.preco_base) : "a confirmar com a Carol") +
        "</dd><dt>Tempo estimado</dt><dd>" + CS.fmtDur(s.duracao_min) + "</dd></dl></div>";
    }

    if (s.opcionais.length) {
      html += '<p class="grupo-rotulo">Quer adicionar algo?</p><p class="texto-suave">Opcionais entram no total e no tempo do atendimento.</p>';
      html += s.opcionais.map(function (o) {
        var marcado = !!estado.opcionais[o.id];
        var selAj = marcado ? estado.opcionais[o.id].ajusteId : null;
        var sub = "";
        if (marcado && o.ajustes.length) {
          sub = '<div class="sub-chips"><p class="grupo-rotulo">Quantidade</p><div class="chips" role="group" aria-label="Opções de ' + CS.esc(o.nome) + '">' +
            o.ajustes.map(function (a) {
              var sel = String(selAj) === String(a.id);
              return '<button type="button" class="chip' + (sel ? " selecionado" : "") + '" data-op-ajuste="' + CS.esc(o.id) + ":" + CS.esc(a.id) + '" aria-pressed="' + sel + '">' +
                CS.esc(a.rotulo) + "<small>" + CS.fmtBRL(a.preco) + (a.duracao_min ? " · " + CS.fmtDur(a.duracao_min) : "") + "</small></button>";
            }).join("") + "</div>" +
            (selAj == null ? '<p class="erro-campo" style="color:var(--erro)">Escolha uma opção para continuar.</p>' : "") + "</div>";
        }
        return '<div><label class="check-grande' + (marcado ? " selecionado" : "") + '">' +
          '<input type="checkbox" data-opcional="' + CS.esc(o.id) + '"' + (marcado ? " checked" : "") + ">" +
          '<span><span class="check-grande__titulo">' + CS.esc(o.nome) + "</span>" +
          (o.descricao ? '<span class="check-grande__meta" style="display:block">' + CS.esc(o.descricao) + "</span>" : "") + "</span>" +
          '<span class="check-grande__preco">+' + CS.fmtBRL(o.preco) + "<small>+" + CS.fmtDur(o.duracao_min) + "</small></span></label>" + sub + "</div>";
      }).join("");
    }

    html += "</section>";
    elConteudo.innerHTML = html;

    CS.$$("[data-comprimento]", elConteudo).forEach(function (b) {
      b.addEventListener("click", function () {
        estado.comprimento = b.getAttribute("data-comprimento");
        estado.gramas = null;
        renderPasso3(); atualizarBarra();
      });
    });
    CS.$$("[data-gramas]", elConteudo).forEach(function (b) {
      b.addEventListener("click", function () {
        estado.gramas = Number(b.getAttribute("data-gramas"));
        renderPasso3(); atualizarBarra();
      });
    });
    CS.$$("[data-ajuste]", elConteudo).forEach(function (b) {
      b.addEventListener("click", function () {
        estado.ajusteId = b.getAttribute("data-ajuste");
        renderPasso3(); atualizarBarra();
      });
    });
    CS.$$("[data-opcional]", elConteudo).forEach(function (input) {
      input.addEventListener("change", function () {
        var id = input.getAttribute("data-opcional");
        if (input.checked) estado.opcionais[id] = { ajusteId: null };
        else delete estado.opcionais[id];
        renderPasso3(); atualizarBarra();
      });
    });
    CS.$$("[data-op-ajuste]", elConteudo).forEach(function (b) {
      b.addEventListener("click", function () {
        var partes = b.getAttribute("data-op-ajuste").split(":");
        estado.opcionais[partes[0]] = { ajusteId: partes[1] };
        renderPasso3(); atualizarBarra();
      });
    });
  }

  /* ---------- Passo 4: Horário ---------- */
  function proximosDias() {
    var dias = [];
    for (var i = 0; i < 30; i++) {
      var iso = CS.hojeISO(i);
      if (CS.diaDaSemanaISO(iso) === 0) continue; /* domingo fechado */
      dias.push(iso);
    }
    return dias;
  }

  function rotuloDia(iso) {
    var d = new Date(iso + "T12:00:00-03:00");
    var semana = new Intl.DateTimeFormat("pt-BR", { timeZone: "America/Sao_Paulo", weekday: "short" }).format(d).replace(".", "");
    var diaMes = new Intl.DateTimeFormat("pt-BR", { timeZone: "America/Sao_Paulo", day: "2-digit", month: "short" }).format(d).replace(".", "");
    return { semana: semana, diaMes: diaMes };
  }

  function renderPasso4() {
    var s = estado.servico;
    if (!s) { irPara(1); return; }
    var dias = proximosDias();
    if (!estado.dataISO) estado.dataISO = dias[0];

    elConteudo.innerHTML =
      '<section class="painel-passo"><h2>Escolha o dia e o horário</h2>' +
      '<p class="passo-sub">Mostramos só os horários onde o atendimento completo cabe (' + CS.fmtDur(duracaoParaHorarios()) + ").</p>" +
      '<div class="cartao-profissional"><img src="/assets/monograma-cs-escuro.svg" alt="Monograma Carol Sol" width="64" height="64">' +
      "<div><strong>Carol Sol</strong><span>especialista em mega hair — é ela quem atende você</span></div></div>" +
      '<p class="grupo-rotulo" id="rot-dia">Dia</p><div class="chips chips--dias" role="group" aria-labelledby="rot-dia">' +
      dias.map(function (iso) {
        var r = rotuloDia(iso);
        var sel = estado.dataISO === iso;
        return '<button type="button" class="chip' + (sel ? " selecionado" : "") + '" data-dia="' + iso + '" aria-pressed="' + sel + '">' +
          r.semana + "<small>" + r.diaMes + "</small></button>";
      }).join("") + "</div>" +
      '<p class="grupo-rotulo" id="rot-horario">Horários de ' + CS.esc(CS.fmtData(estado.dataISO + "T12:00:00-03:00")) + "</p>" +
      '<div id="slots">' + CS.carregandoHTML("Buscando horários…") + "</div></section>";

    CS.$$("[data-dia]", elConteudo).forEach(function (b) {
      b.addEventListener("click", function () {
        estado.dataISO = b.getAttribute("data-dia");
        estado.inicio = null;
        renderPasso4(); atualizarBarra();
      });
    });

    carregarSlots();
  }

  function carregarSlots() {
    var el = CS.$("#slots");
    if (!el) return;
    var url = "/api/horarios?servico_id=" + encodeURIComponent(estado.servico.id) +
      "&duracao_min=" + duracaoParaHorarios() + "&data=" + encodeURIComponent(estado.dataISO);
    CS.api(url).then(function (raw) {
      var slots = CS.normSlots(raw, estado.dataISO);
      if (!slots.length) {
        el.innerHTML = '<div class="vazio">Não há horários livres neste dia para este atendimento. Tente outro dia — ou entre na lista de espera:</div>' +
          '<div class="resumo" style="margin-top:14px"><h3>Lista de espera</h3>' +
          '<p class="texto-suave">Se alguém cancelar um horário compatível, a vaga fica reservada para você por 2 horas na sua área.</p>' +
          '<div class="campo"><label for="espera-nome">Seu nome</label>' +
          '<input type="text" id="espera-nome" autocomplete="name" value="' + CS.esc(estado.nome) + '"></div>' +
          '<div class="campo"><label for="espera-telefone">WhatsApp (com DDD)</label>' +
          '<input type="tel" id="espera-telefone" autocomplete="tel" inputmode="tel" placeholder="(14) 99999-9999" value="' + CS.esc(estado.telefone) + '"></div>' +
          '<p class="grupo-rotulo">Horário preferido</p><div class="chips" role="group" aria-label="Período preferido">' +
          [["qualquer", "Qualquer"], ["manha", "Manhã"], ["tarde", "Tarde"], ["noite", "Noite"]].map(function (p) {
            var sel = estado.esperaPeriodo === p[0];
            return '<button type="button" class="chip' + (sel ? " selecionado" : "") + '" data-espera-periodo="' + p[0] + '" aria-pressed="' + sel + '">' + p[1] + "</button>";
          }).join("") + "</div>" +
          '<div id="espera-erro"></div>' +
          '<button type="button" class="btn btn--bloco" id="btn-espera">Entrar na lista de espera</button></div>';
        ligarEspera(el);
        return;
      }
      el.innerHTML = '<div class="chips" role="group" aria-labelledby="rot-horario">' + slots.map(function (sl) {
        if (!sl.livre) {
          return '<button type="button" class="chip chip--ocupado" disabled aria-disabled="true">' + CS.esc(sl.hora) + "<small>ocupado</small></button>";
        }
        var sel = estado.inicio === sl.inicio;
        return '<button type="button" class="chip' + (sel ? " selecionado" : "") + '" data-slot="' + CS.esc(sl.inicio) + '" aria-pressed="' + sel + '">' + CS.esc(sl.hora) + "</button>";
      }).join("") + "</div>" +
      (estado.inicio ? '<p class="alerta alerta--ok">Horário escolhido: <strong>' + CS.esc(CS.fmtDataHora(estado.inicio)) + "</strong>. Toque em Continuar.</p>" : "");
      CS.$$("[data-slot]", el).forEach(function (b) {
        b.addEventListener("click", function () {
          estado.inicio = b.getAttribute("data-slot");
          carregarSlots(); atualizarBarra();
        });
      });
    }).catch(function (e) {
      el.innerHTML = CS.erroHTML(e.message, true);
      CS.ligarRetry(el, carregarSlots);
    });
  }

  function ligarEspera(el) {
    CS.$$("[data-espera-periodo]", el).forEach(function (b) {
      b.addEventListener("click", function () {
        estado.esperaPeriodo = b.getAttribute("data-espera-periodo");
        CS.$$("[data-espera-periodo]", el).forEach(function (x) {
          var sel = x === b;
          x.classList.toggle("selecionado", sel);
          x.setAttribute("aria-pressed", sel);
        });
      });
    });
    var btn = CS.$("#btn-espera", el);
    if (!btn) return;
    btn.addEventListener("click", function () {
      var nome = CS.$("#espera-nome", el).value.trim();
      var telefone = CS.telDigitos(CS.$("#espera-telefone", el).value);
      var erroEl = CS.$("#espera-erro", el);
      if (nome.length < 2 || (telefone.length !== 12 && telefone.length !== 13)) {
        erroEl.innerHTML = CS.erroHTML("Informe nome e WhatsApp com DDD para entrar na espera.", false);
        return;
      }
      estado.nome = nome;
      estado.telefone = CS.$("#espera-telefone", el).value;
      btn.disabled = true;
      btn.textContent = "Entrando…";
      var p = payloadAgendamento();
      CS.api("/api/receita/espera", {
        method: "POST",
        body: {
          nome: nome, telefone: telefone, servico_id: estado.servico.id,
          grade: p.grade || null, ajuste_id: p.ajuste_id || null, opcionais: p.opcionais,
          periodo_preferencia: estado.esperaPeriodo, data_preferencia: estado.dataISO
        }
      }).then(function (resp) {
        el.innerHTML = '<div class="alerta alerta--ok" role="status"><strong>Você está na lista de espera!</strong> ' +
          CS.esc(resp.mensagem || "Se abrir um horário compatível, avisamos você.") + "</div>" +
          '<p><a class="btn btn--bloco" href="/minha-area">Ver minha área</a></p>' +
          '<p class="texto-suave">Você também pode escolher outro dia acima para agendar agora.</p>';
      }).catch(function (e) {
        btn.disabled = false;
        btn.textContent = "Entrar na lista de espera";
        erroEl.innerHTML = CS.erroHTML(e.message, false);
      });
    });
  }

  /* ---------- Passo 5: Dados + sinal ---------- */
  function linhasResumo() {
    var s = estado.servico;
    var c = calculo();
    var linhas = [["Serviço", s.nome]];
    if (s.tipo_preco === "grade" && estado.comprimento) {
      linhas.push(["Comprimento / quantidade", estado.comprimento + " · " + estado.gramas + " g"]);
    }
    var aj = ajusteServicoSel();
    if (aj) linhas.push(["Opção", aj.rotulo]);
    c.ops.forEach(function (x) {
      linhas.push(["+ " + x.opcional.nome + (x.ajuste ? " (" + x.ajuste.rotulo + ")" : ""), CS.fmtBRL(x.preco)]);
    });
    if (estado.inicio) linhas.push(["Data e hora", CS.fmtDataHora(estado.inicio)]);
    linhas.push(["Tempo estimado", CS.fmtDur(s.precisa_avaliacao ? AVALIACAO_MIN : c.duracao)]);
    return linhas;
  }

  function resumoHTML() {
    var s = estado.servico;
    var c = calculo();
    var linhas = linhasResumo().map(function (l) {
      return "<dt>" + CS.esc(l[0]) + "</dt><dd>" + CS.esc(l[1]) + "</dd>";
    }).join("");
    var totalLinha;
    if (s.precisa_avaliacao) {
      totalLinha = "<dt>Avaliação (agora)</dt><dd>" + CS.fmtBRL(AVALIACAO_VALOR) + "</dd>" +
        (c.total != null ? "<dt>Serviço estimado</dt><dd>" + CS.fmtBRL(c.total) + "</dd>" : "");
    } else {
      totalLinha = "<dt>Total</dt><dd>" + (c.total != null ? CS.fmtBRL(c.total) : "a confirmar") + "</dd>";
    }
    return '<div class="resumo"><h3>Resumo do agendamento</h3><dl>' + linhas +
      '<div class="resumo__total" style="display:contents">' + totalLinha + "</div></dl>" +
      '<p class="texto-suave" style="margin:10px 0 0">O valor final é confirmado pelo sistema ao concluir.</p></div>';
  }

  function renderPasso5() {
    var s = estado.servico;
    if (!s) { irPara(1); return; }
    var c = calculo();
    var sinal = CS.sinalExibicao(s, c.total || 0);
    var avisoSinal = "";
    if (s.precisa_avaliacao) {
      avisoSinal = '<div class="alerta alerta--info"><strong>Avaliação:</strong> ' + CS.fmtBRL(AVALIACAO_VALOR) +
        " via Pix para reservar. Se você fechar o serviço, esse valor é abatido do total.</div>";
    } else if (sinal > 0) {
      avisoSinal = '<div class="alerta alerta--info"><strong>Sinal de reserva:</strong> ' + CS.fmtBRL(sinal) +
        " via Pix para garantir seu horário. O valor é abatido do total no dia do atendimento.</div>";
    }

    elConteudo.innerHTML =
      '<section class="painel-passo"><h2>Seus dados</h2>' +
      '<p class="passo-sub">Sem criar conta: só nome e WhatsApp para confirmarmos seu horário.</p>' +
      '<div id="erro-passo5"></div>' +
      '<div class="campo"><label for="campo-nome">Seu nome</label>' +
      '<input type="text" id="campo-nome" autocomplete="name" placeholder="Ex.: Maria Silva" value="' + CS.esc(estado.nome) + '"></div>' +
      '<div class="campo"><label for="campo-telefone">WhatsApp (com DDD)</label>' +
      '<input type="tel" id="campo-telefone" autocomplete="tel" inputmode="tel" placeholder="(14) 99999-9999" value="' + CS.esc(estado.telefone) + '">' +
      '<p class="ajuda">É para este número que enviamos a confirmação e os lembretes.</p></div>' +
      '<div id="area-beneficio"></div>' +
      resumoHTML() + avisoSinal +
      '<div id="area-pix"></div></section>';

    var nomeEl = CS.$("#campo-nome"), telEl = CS.$("#campo-telefone");
    nomeEl.addEventListener("input", function () { estado.nome = nomeEl.value; atualizarBarra(); });
    var timerBeneficio = null;
    telEl.addEventListener("input", function () {
      telEl.value = CS.mascaraTelefone(telEl.value);
      estado.telefone = telEl.value;
      atualizarBarra();
      clearTimeout(timerBeneficio);
      timerBeneficio = setTimeout(carregarBeneficios, 500);
    });
    carregarBeneficios();
  }

  /* Benefícios do plano/pacote: cotação no servidor com o telefone (sem consumir). */
  function carregarBeneficios() {
    var area = CS.$("#area-beneficio");
    if (!area || !estado.servico || estado.servico.precisa_avaliacao) return;
    var tel = CS.telDigitos(estado.telefone);
    if (tel.length !== 12 && tel.length !== 13) { area.innerHTML = ""; return; }
    var p = payloadAgendamento();
    CS.api("/api/cotacao", {
      method: "POST",
      body: {
        servico_id: estado.servico.id, grade: p.grade || null, ajuste_id: p.ajuste_id || null,
        opcionais: p.opcionais, telefone: tel, beneficio: estado.beneficio
      }
    }).then(function (resp) {
      estado.beneficiosInfo = resp.beneficios || null;
      estado.cotacaoBeneficio = resp.com_beneficio || null;
      renderBeneficios();
    }).catch(function () { /* benefício é refinamento; o agendamento segue */ });
  }

  function renderBeneficios() {
    var area = CS.$("#area-beneficio");
    if (!area) return;
    var b = estado.beneficiosInfo;
    if (!b || (!b.assinatura && !b.pacote)) { area.innerHTML = ""; return; }
    var temCredito = b.assinatura && b.assinatura.credito && b.assinatura.credito.restantes > 0;
    var temPacote = b.pacote && b.pacote.restantes > 0;
    var temDesconto = b.assinatura && b.assinatura.vigente && b.assinatura.desconto_extras_pct > 0;
    if (!temCredito && !temPacote && !temDesconto) {
      area.innerHTML = b.assinatura && b.assinatura.status === "inadimplente"
        ? '<div class="alerta alerta--aviso">Seu plano está com a mensalidade pendente: os benefícios ficam pausados até o pagamento. <a href="/minha-area">Pagar na minha área</a></div>'
        : "";
      return;
    }
    var opcoes = [];
    if (temCredito) opcoes.push(["assinatura", "Usar crédito do plano " + b.assinatura.plano_nome + " (" + b.assinatura.credito.restantes + " restante(s) neste ciclo)"]);
    if (temPacote) opcoes.push(["pacote", "Usar saldo do pacote " + b.pacote.pacote_nome + " (" + b.pacote.restantes + " restante(s))"]);
    if (opcoes.length === 1) opcoes[0][0] = "auto";
    opcoes.push(["nenhum", "Não usar agora (pagar o valor normal)"]);
    var cb = estado.cotacaoBeneficio;
    var totalTxt = cb && estado.beneficio !== "nenhum"
      ? '<p><strong>Com o benefício, você paga ' + CS.fmtBRL(cb.total) + " no dia" + (cb.sem_sinal ? " — sem sinal" : "") + ".</strong> " +
        (cb.componentes && cb.componentes.desconto_extras > 0
          ? "Desconto de " + CS.fmtBRL(cb.componentes.desconto_extras) + " nos extras já incluído. "
          : "") +
        "O valor é confirmado pelo sistema ao concluir.</p>"
      : "";
    area.innerHTML = '<div class="resumo"><h3>Você tem benefício para este serviço 💛</h3>' +
      (temDesconto ? '<p class="texto-suave">Seu plano dá ' + b.assinatura.desconto_extras_pct + "% de desconto nos extras (opcionais).</p>" : "") +
      opcoes.map(function (o) {
        var sel = estado.beneficio === o[0] || (o[0] === "auto" && (estado.beneficio === "assinatura" || estado.beneficio === "pacote"));
        return '<label class="check-grande' + (sel ? " selecionado" : "") + '">' +
          '<input type="radio" name="beneficio" value="' + o[0] + '"' + (sel ? " checked" : "") + ">" +
          '<span><span class="check-grande__titulo">' + CS.esc(o[1]) + "</span></span></label>";
      }).join("") + totalTxt + "</div>";
    CS.$$("input[name=beneficio]", area).forEach(function (input) {
      input.addEventListener("change", function () {
        estado.beneficio = input.value;
        carregarBeneficios();
      });
    });
  }

  function payloadAgendamento() {
    var s = estado.servico;
    var p = {
      nome: estado.nome.trim(),
      telefone: CS.telDigitos(estado.telefone),
      servico_id: s.id,
      inicio: estado.inicio
    };
    if (s.tipo_preco === "grade") p.grade = { comprimento: estado.comprimento, gramas: estado.gramas };
    if (s.tipo_preco === "ajustes") p.ajuste_id = estado.ajusteId;
    p.opcionais = opcionaisSelecionados().map(function (x) {
      return x.ajuste ? { id: x.opcional.id, ajuste_id: x.ajuste.id } : x.opcional.id;
    });
    p.beneficio = estado.beneficio;
    return p;
  }

  function extrairAgendamento(resp) {
    if (!resp || typeof resp !== "object") return {};
    return resp.agendamento || resp.dados || resp;
  }

  function confirmarAgendamento() {
    if (estado.enviando) return;
    estado.enviando = true;
    btnContinuar.textContent = "Confirmando…";
    atualizarBarra();
    var erroEl = CS.$("#erro-passo5");
    if (erroEl) erroEl.innerHTML = "";

    CS.api("/api/agendamentos", { method: "POST", body: payloadAgendamento() }).then(function (resp) {
      estado.agendamento = extrairAgendamento(resp);
      var ag = estado.agendamento;
      var sinalValor = CS.num(ag.sinal_valor != null ? ag.sinal_valor : (resp && resp.sinal && resp.sinal.valor));
      var precisaSinal = sinalValor > 0 &&
        ag.sinal_status !== "pago" && ag.sinal_status !== "simulado_pago" && ag.sinal_status !== "nao_exigido";
      estado.enviando = false;
      if (precisaSinal) {
        gerarSinal();
      } else {
        irPara(6);
      }
    }).catch(function (e) {
      estado.enviando = false;
      btnContinuar.textContent = "Confirmar agendamento";
      atualizarBarra();
      if (erroEl) erroEl.innerHTML = CS.erroHTML(e.message, false);
      if (e.status === 409) {
        CS.toast("Esse horário foi ocupado. Escolha outro.", "erro");
        estado.inicio = null;
        irPara(4);
      }
    });
  }

  function gerarSinal() {
    var area = CS.$("#area-pix");
    if (!area) { irPara(6); return; }
    estado.pixAberto = true;
    atualizarBarra();
    area.innerHTML = CS.carregandoHTML("Gerando o Pix do sinal…");
    CS.api("/api/pagamentos/sinal", { method: "POST", body: { agendamento_id: estado.agendamento.id } })
      .then(function (resp) {
        estado.sinalInfo = resp || {};
        mostrarPix(resp || {});
      })
      .catch(function (e) {
        area.innerHTML = CS.erroHTML("Seu horário foi reservado, mas o Pix não foi gerado: " + e.message, true) +
          '<p class="mt-2"><a class="btn btn--contorno" href="/minha-area">Ver na minha área</a></p>';
        CS.ligarRetry(area, gerarSinal);
      });
  }

  function mostrarPix(resp) {
    var area = CS.$("#area-pix");
    var ag = estado.agendamento;
    var status = String(resp.status || resp.sinal_status || ag.sinal_status || "");
    var simulado = resp.simulado === true || resp.modo === "simulado" || CS.modoPagamento() === "simulado" || status.indexOf("simulado") !== -1;
    var codigo = resp.pix_copia_cola || resp.copia_e_cola || resp.qr_texto || resp.qr_code || resp.codigo_pix || "";
    var checkout = resp.checkout_url || resp.link_pagamento || resp.url || "";
    var valor = CS.num(resp.valor != null ? resp.valor : ag.sinal_valor);

    if (status === "pago" || status === "simulado_pago") { irPara(6); return; }

    var html = '<div class="pix-caixa"><h3>Pague o sinal via Pix</h3>' +
      "<p>Valor do sinal: <strong>" + CS.fmtBRL(valor) + "</strong>. Seu horário fica reservado enquanto você paga.</p>";
    if (simulado) {
      html += '<p class="aviso-teste">Ambiente de teste — nenhum valor real será cobrado. Use o botão abaixo para simular o pagamento.</p>';
    }
    if (codigo) {
      html += "<p>Copie o código Pix:</p><code>" + CS.esc(codigo) + "</code>" +
        '<button type="button" class="btn btn--contorno btn--bloco" id="btn-copiar-pix">Copiar código Pix</button>';
    }
    if (checkout) {
      html += '<p class="mt-2"><a class="btn btn--bloco" href="' + CS.esc(checkout) + '" target="_blank" rel="noopener">Pagar agora</a></p>';
    }
    html += '<p class="mt-2"><button type="button" class="btn btn--bloco" id="btn-ja-paguei">' +
      (simulado ? "Confirmar pagamento (teste)" : "Já paguei") + "</button></p>" +
      '<p class="texto-suave">Depois de pagar, toque no botão para confirmarmos seu horário.</p></div>';
    area.innerHTML = html;

    var copiar = CS.$("#btn-copiar-pix");
    if (copiar) {
      copiar.addEventListener("click", function () {
        if (navigator.clipboard) {
          navigator.clipboard.writeText(codigo).then(function () { CS.toast("Código Pix copiado."); });
        } else {
          CS.toast("Selecione e copie o código acima.");
        }
      });
    }
    CS.$("#btn-ja-paguei").addEventListener("click", function () {
      var b = this;
      b.disabled = true;
      b.textContent = "Verificando…";
      /* Teste: confirma o Pix simulado pelo pagamento gerado.
         Produção (SumUp): consulta o status real do agendamento. */
      var chamada = simulado && resp.pagamento_id
        ? CS.api("/api/pagamentos/confirmar-teste", { method: "POST", body: { pagamento_id: resp.pagamento_id } })
        : CS.api("/api/agendamentos/" + encodeURIComponent(ag.id) + "/status");
      chamada.then(function (r2) {
        var ag2 = (r2 && r2.agendamento) || r2 || {};
        var st2 = String(ag2.sinal_status || "");
        if (st2 === "pago" || st2 === "simulado_pago") {
          estado.agendamento = Object.assign({}, estado.agendamento, ag2);
          irPara(6);
        } else {
          b.disabled = false;
          b.textContent = simulado ? "Confirmar pagamento (teste)" : "Já paguei";
          CS.toast("Pagamento ainda não confirmado. Aguarde alguns segundos e tente de novo.", "erro");
        }
      }).catch(function (e) {
        b.disabled = false;
        b.textContent = simulado ? "Confirmar pagamento (teste)" : "Já paguei";
        CS.toast(e.message, "erro");
      });
    });
  }

  /* ---------- Passo 6: Confirmação ---------- */
  function textoWhatsConfirmacao() {
    var ag = estado.agendamento || {};
    var s = estado.servico;
    var linhas = ["Olá, Carol! Acabei de agendar pelo site."];
    linhas.push("Serviço: " + (s ? s.nome : "agendamento"));
    linhasResumo().slice(1).forEach(function (l) { linhas.push(l[0] + ": " + l[1]); });
    linhas.push("Nome: " + estado.nome.trim());
    if (ag.preco_total != null) linhas.push("Total: " + CS.fmtBRL(ag.preco_total));
    return linhas.join("\n");
  }

  function renderPasso6() {
    var ag = estado.agendamento || {};
    var s = estado.servico;
    var inicio = ag.inicio || estado.inicio;
    var total = ag.preco_total != null ? CS.num(ag.preco_total) : calculo().total;
    var sinalTxt = {
      pago: "Sinal pago",
      simulado_pago: "Sinal confirmado (ambiente de teste)",
      aguardando: "Sinal aguardando pagamento",
      nao_exigido: "Sem sinal"
    }[ag.sinal_status] || "";

    var linhas = [["Serviço", s ? s.nome : "—"]];
    if (s && s.tipo_preco === "grade" && estado.comprimento) linhas.push(["Comprimento / quantidade", estado.comprimento + " · " + estado.gramas + " g"]);
    var aj = ajusteServicoSel();
    if (aj) linhas.push(["Opção", aj.rotulo]);
    opcionaisSelecionados().forEach(function (x) {
      linhas.push(["+ " + x.opcional.nome + (x.ajuste ? " (" + x.ajuste.rotulo + ")" : ""), CS.fmtBRL(x.preco)]);
    });
    if (inicio) linhas.push(["Data e hora", CS.fmtDataHora(inicio)]);
    if (ag.duracao_min != null) linhas.push(["Tempo estimado", CS.fmtDur(ag.duracao_min)]);
    if (sinalTxt) linhas.push(["Sinal", sinalTxt]);
    var beneficioSnap = ag.snapshot && ag.snapshot.beneficio;
    if (beneficioSnap && beneficioSnap.rotulo) {
      linhas.push(["Benefício aplicado", beneficioSnap.rotulo + " (serviço coberto, sem sinal)"]);
    } else if (beneficioSnap && beneficioSnap.tipo === "assinatura_desconto") {
      linhas.push(["Benefício aplicado", "Desconto do plano nos extras"]);
    }

    elConteudo.innerHTML =
      '<section class="painel-passo texto-centro"><div class="sucesso-icone" aria-hidden="true">✓</div>' +
      "<h2>Horário confirmado!</h2>" +
      '<p class="passo-sub">' + CS.esc(estado.nome.trim().split(" ")[0] || "Pronto") + ", seu horário com a Carol está garantido. Você também recebe a confirmação e os lembretes no WhatsApp.</p>" +
      '<div class="resumo" style="text-align:left"><h3>Resumo</h3><dl>' +
      linhas.map(function (l) { return "<dt>" + CS.esc(l[0]) + "</dt><dd>" + CS.esc(l[1]) + "</dd>"; }).join("") +
      (total != null ? '<dt class="resumo__total">Total</dt><dd class="resumo__total">' + CS.fmtBRL(total) + "</dd>" : "") +
      "</dl></div>" +
      '<div id="area-recomendados" style="text-align:left"></div>' +
      "<h3>Mensagem para a Carol</h3>" +
      '<div class="previa-whats" style="text-align:left">' + CS.esc(textoWhatsConfirmacao()) + "</div>" +
      '<p><a class="btn btn--bloco" href="' + CS.esc(CS.whatsLink(textoWhatsConfirmacao())) + '" target="_blank" rel="noopener">Enviar pelo WhatsApp</a></p>' +
      '<p><a class="btn btn--contorno btn--bloco" href="/minha-area">Ver minha área</a></p>' +
      '<p><a class="btn btn--contorno btn--bloco" href="/agendar">Agendar outro horário</a></p></section>';
    carregarRecomendados();
  }

  /* Produto de cuidado na confirmação: retirar no salão no dia, Pix separado. */
  function carregarRecomendados() {
    var area = CS.$("#area-recomendados");
    if (!area || !estado.servico || !estado.agendamento || !estado.agendamento.id) return;
    CS.api("/api/receita/recomendados?servico_id=" + encodeURIComponent(estado.servico.id) +
      "&agendamento_id=" + encodeURIComponent(estado.agendamento.id)).then(function (resp) {
      estado.recomendados = resp.produtos || [];
      if (!estado.recomendados.length) { area.innerHTML = ""; return; }
      area.innerHTML = '<div class="resumo"><h3>Cuide do seu mega hair em casa 💛</h3>' +
        '<p class="texto-suave">A Carol recomenda para este serviço. Adicione agora e retire no salão no dia do atendimento, sem frete.</p>' +
        estado.recomendados.map(function (p) {
          var variantes = (p.variantes || []).filter(function (v) { return v.disponivel; });
          var selectVar = variantes.length
            ? '<div class="campo"><label for="rec-var-' + CS.esc(p.id) + '">Opção</label><select id="rec-var-' + CS.esc(p.id) + '">' +
              variantes.map(function (v) {
                return '<option value="' + CS.esc(v.id) + '">' + CS.esc(v.nome) + " — " + CS.fmtBRL(v.preco) + "</option>";
              }).join("") + "</select></div>"
            : "";
          return '<div class="card" style="margin-bottom:12px">' +
            (p.foto ? '<div class="card__foto"><img src="' + CS.esc(p.foto) + '" alt="' + CS.esc(p.nome) + '" loading="lazy"></div>' : "") +
            "<h3>" + CS.esc(p.nome) + "</h3>" +
            (p.descricao ? '<p class="texto-suave">' + CS.esc(p.descricao) + "</p>" : "") +
            '<p class="card__preco">' + CS.fmtBRL(p.preco_a_partir_de) + ' <small>no Pix: ' + CS.fmtBRL(p.preco_pix) + "</small></p>" +
            selectVar +
            '<label class="check-grande"><input type="checkbox" data-recomendado="' + CS.esc(p.id) + '">' +
            '<span><span class="check-grande__titulo">Adicionar e retirar no salão</span></span></label></div>';
        }).join("") +
        '<div id="recomendados-erro"></div><div id="recomendados-pix"></div>' +
        '<button type="button" class="btn btn--bloco" id="btn-recomendados">Adicionar selecionados</button>' +
        '<p class="texto-suave">O pagamento dos produtos é um Pix separado do sinal, com 5% de desconto.</p></div>';
      CS.$("#btn-recomendados").addEventListener("click", aceitarRecomendados);
    }).catch(function () { area.innerHTML = ""; });
  }

  function aceitarRecomendados() {
    var itens = CS.$$("[data-recomendado]:checked").map(function (input) {
      var produtoId = input.getAttribute("data-recomendado");
      var sel = CS.$("#rec-var-" + produtoId);
      return { produto_id: produtoId, variante_id: sel ? sel.value : null, quantidade: 1 };
    });
    var erroEl = CS.$("#recomendados-erro");
    if (!itens.length) {
      erroEl.innerHTML = CS.erroHTML("Marque ao menos um produto para adicionar.", false);
      return;
    }
    var btn = CS.$("#btn-recomendados");
    btn.disabled = true;
    btn.textContent = "Adicionando…";
    CS.api("/api/receita/agendamentos/" + encodeURIComponent(estado.agendamento.id) + "/produtos", {
      method: "POST", body: { itens: itens }
    }).then(function (resp) {
      estado.pedidoProdutos = resp.pedido;
      btn.classList.add("oculto");
      var pixEl = CS.$("#recomendados-pix");
      pixEl.innerHTML = '<div class="pix-caixa"><h3>Pedido ' + CS.esc(resp.pedido.numero) + " — retirar no salão</h3>" +
        "<p>Total: <strong>" + CS.fmtBRL(resp.pedido.total) + "</strong> (Pix com desconto, sem frete). " +
        "Retire no dia do seu atendimento.</p>" +
        (resp.ambiente_teste ? '<p class="aviso-teste">Ambiente de teste — nenhum valor real será cobrado.</p>' : "") +
        (resp.pedido.pix_copia_cola ? "<p>Copie o código Pix:</p><code>" + CS.esc(resp.pedido.pix_copia_cola) + "</code>" : "") +
        '<p class="mt-2"><button type="button" class="btn btn--bloco" id="btn-pagar-produtos">' +
        (resp.ambiente_teste ? "Confirmar pagamento (teste)" : "Já paguei") + "</button></p></div>";
      CS.$("#btn-pagar-produtos").addEventListener("click", function () {
        var b = this;
        b.disabled = true;
        b.textContent = "Verificando…";
        CS.api("/api/loja/pedidos/" + encodeURIComponent(resp.pedido.id) + "/confirmar-teste", { method: "POST", body: {} })
          .then(function () {
            pixEl.innerHTML = '<div class="alerta alerta--ok" role="status"><strong>Produtos garantidos!</strong> ' +
              "Pedido " + CS.esc(resp.pedido.numero) + " pago. A Carol deixa tudo separado para você retirar no dia do atendimento. 💛</div>";
          }).catch(function (e) {
            b.disabled = false;
            b.textContent = "Confirmar pagamento (teste)";
            CS.toast(e.message, "erro");
          });
      });
    }).catch(function (e) {
      btn.disabled = false;
      btn.textContent = "Adicionar selecionados";
      erroEl.innerHTML = CS.erroHTML(e.message, false);
    });
  }

  /* ---------- Navegação ---------- */
  function renderPasso() {
    if (estado.passo === 1) renderPasso1();
    else if (estado.passo === 2) renderPasso2();
    else if (estado.passo === 3) renderPasso3();
    else if (estado.passo === 4) renderPasso4();
    else if (estado.passo === 5) renderPasso5();
    else renderPasso6();
  }

  btnVoltar.addEventListener("click", function () {
    if (estado.passo > 1) irPara(estado.passo - 1);
  });

  btnContinuar.addEventListener("click", function () {
    if (!passoValido(estado.passo)) return;
    if (estado.passo === 5) { confirmarAgendamento(); return; }
    irPara(estado.passo + 1);
  });

  /* ---------- Pré-seleção e repetição ---------- */
  function aplicarPrefill(p) {
    if (!p) return false;
    var servicoId = p.servico_id || (p.servico && p.servico.id) || p.servicoId;
    if (servicoId == null) return false;
    if (!selecionarServico(servicoId)) return false;
    var grade = p.grade || (p.snapshot && p.snapshot.grade);
    if (grade) {
      estado.comprimento = String(grade.comprimento != null ? grade.comprimento : "");
      estado.gramas = grade.gramas != null ? Number(grade.gramas) : null;
    }
    var ajusteId = p.ajuste_id || (p.snapshot && p.snapshot.ajuste_id);
    if (ajusteId != null) estado.ajusteId = ajusteId;
    var ops = p.opcionais || (p.snapshot && p.snapshot.opcionais) || [];
    CS.asArray(ops).forEach(function (o) {
      if (o && typeof o === "object") {
        var id = o.id != null ? o.id : o.opcional_id;
        if (id != null) estado.opcionais[id] = { ajusteId: o.ajuste_id != null ? o.ajuste_id : null };
      } else if (o != null) {
        estado.opcionais[o] = { ajusteId: null };
      }
    });
    return true;
  }

  function iniciar() {
    CS.carregarCatalogo().then(function (catalogo) {
      estado.catalogo = catalogo;

      var servicoQ = CS.query("servico");
      var categoriaQ = CS.query("categoria");
      var repetirQ = CS.query("repetir");

      function comecar() {
        if (servicoQ && selecionarServico(servicoQ)) { irPara(3); return; }
        if (categoriaQ) {
          var existe = catalogo.categorias.some(function (c) { return String(c.id) === String(categoriaQ); });
          if (existe) { estado.categoriaId = categoriaQ; irPara(2); return; }
        }
        irPara(1);
      }

      if (repetirQ) {
        var guardado = null;
        try { guardado = JSON.parse(sessionStorage.getItem("cs_repetir") || "null"); } catch (e) { guardado = null; }
        if (guardado && aplicarPrefill(guardado)) {
          sessionStorage.removeItem("cs_repetir");
          irPara(calculo().completo ? 4 : 3);
          return;
        }
        if (/^\d+$/.test(repetirQ)) {
          CS.api("/api/cliente/repetir", { method: "POST", body: { agendamento_id: Number(repetirQ) } })
            .then(function (resp) {
              var p = resp && (resp.prefill || resp.dados || resp);
              if (aplicarPrefill(p)) { irPara(calculo().completo ? 4 : 3); }
              else comecar();
            })
            .catch(function () {
              CS.toast("Entre na Minha área para repetir um serviço.", "erro");
              comecar();
            });
          return;
        }
      }
      comecar();
    }).catch(function (e) {
      elConteudo.innerHTML = '<section class="painel-passo">' + CS.erroHTML(e.message, true) +
        '<p class="mt-2">Você também pode agendar pelo WhatsApp: <a href="' + CS.esc(CS.whatsLink("Olá, Carol! Quero agendar um horário.")) + '">chamar a Carol</a>.</p></section>';
      CS.ligarRetry(elConteudo, iniciar);
    });
  }

  atualizarProgresso();
  atualizarBarra();
  iniciar();
})();
