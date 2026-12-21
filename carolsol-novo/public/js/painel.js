/* CarolSol Novo — Painel da Carol (Admin, Fase 1) */
(function () {
  "use strict";
  var CS = window.CS;

  document.getElementById("ano").textContent = new Date().getFullYear();
  CS.carregarConfigPublica().then(CS.atualizarLinksWhats);

  var estado = {
    aba: "hoje",
    dataHoje: CS.hojeISO(0),
    servicos: [],
    categorias: [],
    opcionais: [],
    clientes: [],
    editandoServicoId: null,
    editandoOpcionalId: null,
    tipoPreco: "grade",
    grade: { gramas: [100, 150, 200, 250, 300, 350], linhas: [] },
    configBruta: null,
    configForma: "mapa"
  };

  function tratarErro(e) {
    if (e && e.status === 401) { window.location.href = "/entrar"; return true; }
    if (e && e.corpo && (e.corpo.troca_senha_obrigatoria || e.corpo.precisa_trocar_senha)) {
      abrirModalSenha();
      return true;
    }
    return false;
  }

  function adminApi(caminho, opcoes) {
    return CS.api(caminho, opcoes).catch(function (e) {
      if (tratarErro(e)) return new Promise(function () { /* redirecionando */ });
      throw e;
    });
  }

  /* ---------- Abas ---------- */
  function trocarAba(aba) {
    estado.aba = aba;
    CS.$$(".aba").forEach(function (b) {
      b.classList.toggle("ativa", b.getAttribute("data-aba") === aba);
    });
    ["hoje", "servicos", "novo", "opcionais", "clientes", "lembretes", "avaliacoes", "loja-pedidos", "loja-produtos", "loja-importar", "loja-cupons", "cursos", "matriculas", "certificados", "elo", "receita", "whatsapp", "config"].forEach(function (a) {
      CS.$("#aba-" + a).classList.toggle("oculto", a !== aba);
    });
    if (aba !== "whatsapp") pararPollingWhatsApp();
    if (aba === "hoje") carregarHoje();
    if (aba === "servicos") carregarServicos();
    if (aba === "novo") prepararFormServico();
    if (aba === "opcionais") carregarOpcionais();
    if (aba === "clientes") carregarClientes();
    if (aba === "lembretes") carregarLembretes();
    if (aba === "avaliacoes") carregarAvaliacoes();
    if (aba.indexOf("loja-") === 0 && window.PainelLoja) window.PainelLoja.carregar(aba);
    if (["cursos", "matriculas", "certificados"].indexOf(aba) >= 0 && window.PainelCursos) window.PainelCursos.carregar(aba);
    if (aba === "elo" && window.PainelElo) window.PainelElo.carregar();
    if (aba === "receita" && window.PainelReceita) window.PainelReceita.carregar();
    if (aba === "whatsapp") carregarWhatsApp();
    if (aba === "config") carregarConfig();
    window.scrollTo({ top: 0, behavior: "smooth" });
  }

  CS.$$(".aba").forEach(function (b) {
    b.addEventListener("click", function () { trocarAba(b.getAttribute("data-aba")); });
  });

  /* ---------- Modal genérico ---------- */
  function abrirModal(html) {
    CS.$("#modal-raiz").innerHTML = '<div class="modal-fundo" role="dialog" aria-modal="true"><div class="modal">' + html + "</div></div>";
    CS.$(".modal-fundo").addEventListener("click", function (e) {
      if (e.target === this) fecharModal();
    });
  }
  function fecharModal() { CS.$("#modal-raiz").innerHTML = ""; }

  function abrirModalSenha() {
    abrirModal(
      "<h3>Crie sua senha</h3><p class='passo-sub'>Por segurança, troque a senha inicial antes de continuar.</p>" +
      '<div id="modal-senha-erro"></div>' +
      '<div class="campo"><label for="m-senha-atual">Senha atual</label><input type="password" id="m-senha-atual" autocomplete="current-password"></div>' +
      '<div class="campo"><label for="m-nova-senha">Nova senha</label><input type="password" id="m-nova-senha" autocomplete="new-password" placeholder="Mínimo de 8 caracteres"></div>' +
      '<div class="campo"><label for="m-confirma-senha">Repita a nova senha</label><input type="password" id="m-confirma-senha" autocomplete="new-password"></div>' +
      '<div class="modal__acoes"><button type="button" class="btn" id="m-btn-senha">Salvar e continuar</button></div>'
    );
    CS.$("#m-btn-senha").addEventListener("click", function () {
      var nova = CS.$("#m-nova-senha").value;
      if (nova.length < 8) { CS.$("#modal-senha-erro").innerHTML = CS.erroHTML("A nova senha precisa ter pelo menos 8 caracteres.", false); return; }
      if (nova !== CS.$("#m-confirma-senha").value) { CS.$("#modal-senha-erro").innerHTML = CS.erroHTML("As senhas não conferem.", false); return; }
      CS.api("/api/admin/senha", { method: "POST", body: { senha_atual: CS.$("#m-senha-atual").value, nova_senha: nova } })
        .then(function () { fecharModal(); CS.toast("Senha trocada com sucesso!"); trocarAba(estado.aba); })
        .catch(function (e) { CS.$("#modal-senha-erro").innerHTML = CS.erroHTML(e.message, false); });
    });
  }

  /* ---------- Hoje ---------- */
  function nomeCliente(ag) {
    return ag.cliente_nome || (ag.cliente && ag.cliente.nome) || "Cliente";
  }
  function telCliente(ag) {
    return ag.cliente_telefone || (ag.cliente && ag.cliente.telefone) || "";
  }
  function nomeServicoAg(ag) {
    return ag.servico_nome || (ag.servico && ag.servico.nome) ||
      (ag.snapshot && ag.snapshot.servico && ag.snapshot.servico.nome) || "Serviço";
  }
  function ehAvaliacaoPendente(ag) {
    return ag.status !== "concluido" && ag.status !== "cancelado" &&
      (ag.avaliacao_pendente === true || ag.tipo === "avaliacao" || ag.status === "aguardando_avaliacao" ||
       (ag.snapshot && ag.snapshot.avaliacao_pendente === true));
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

  function carregarHoje() {
    var el = CS.$("#hoje-lista");
    el.innerHTML = CS.carregandoHTML("Carregando a agenda…");
    adminApi("/api/admin/hoje?data=" + encodeURIComponent(estado.dataHoje)).then(function (raw) {
      var ags = CS.asArray(raw && (raw.agendamentos || raw));
      ags.sort(function (a, b) { return String(a.inicio).localeCompare(String(b.inicio)); });

      var ativos = ags.filter(function (a) { return a.status !== "cancelado"; });
      var receita = ativos.reduce(function (acc, a) { return acc + CS.num(a.preco_total); }, 0);
      CS.$("#hoje-resumo").innerHTML = '<div class="resumo-numeros">' +
        '<div class="numero-card"><strong>' + ativos.length + "</strong><span>atendimentos</span></div>" +
        '<div class="numero-card"><strong>' + ativos.filter(function (a) { return a.status === "concluido"; }).length + "</strong><span>concluídos</span></div>" +
        '<div class="numero-card"><strong>' + CS.fmtBRL(receita) + "</strong><span>previsto no dia</span></div></div>";

      if (!ags.length) {
        el.innerHTML = '<div class="vazio">Nenhum atendimento neste dia. Aproveite para divulgar um horário livre!</div>';
        return;
      }
      el.innerHTML = '<div class="lista-itens">' + ags.map(function (ag) {
        var tel = telCliente(ag);
        var acoes = "";
        if (ag.status !== "concluido" && ag.status !== "cancelado") {
          acoes += '<button type="button" class="btn btn--pequeno" data-concluir="' + CS.esc(ag.id) + '">Concluir atendimento</button>';
        }
        if (ehAvaliacaoPendente(ag)) {
          acoes += '<button type="button" class="btn btn--marrom btn--pequeno" data-aprovar="' + CS.esc(ag.id) + '">Aprovar avaliação</button>';
        }
        if (tel) {
          acoes += '<a class="btn btn--contorno btn--pequeno" href="https://wa.me/' + CS.telDigitos(tel) + '" target="_blank" rel="noopener">WhatsApp</a>';
        }
        return '<article class="item-linha"><div class="horario-badge">' + CS.esc(CS.fmtHora(ag.inicio)) +
          "<small>" + CS.fmtDur(ag.duracao_min) + "</small></div>" +
          '<div class="item-linha__corpo"><h3>' + CS.esc(nomeCliente(ag)) + "</h3>" +
          '<p class="texto-suave">' + CS.esc(nomeServicoAg(ag)) +
          (tel ? " · " + CS.esc(CS.fmtTelefone(tel)) : "") +
          (ag.preco_total != null ? " · " + CS.fmtBRL(ag.preco_total) : "") + "</p>" +
          statusEtiqueta(ag.status) +
          (ag.sinal_status === "aguardando" ? ' <span class="etiqueta etiqueta--aviso">Sinal pendente</span>' : "") +
          (ehAvaliacaoPendente(ag) ? ' <span class="etiqueta etiqueta--cobre">Avaliação</span>' : "") +
          '</div><div class="item-linha__acoes">' + acoes + "</div></article>";
      }).join("") + "</div>";

      CS.$$("[data-concluir]", el).forEach(function (b) {
        b.addEventListener("click", function () {
          var ag = ags.filter(function (a) { return String(a.id) === b.getAttribute("data-concluir"); })[0];
          abrirConcluir(ag);
        });
      });
      CS.$$("[data-aprovar]", el).forEach(function (b) {
        b.addEventListener("click", function () {
          b.disabled = true;
          adminApi("/api/admin/agendamentos/" + encodeURIComponent(b.getAttribute("data-aprovar")) + "/aprovar-avaliacao", { method: "POST", body: {} })
            .then(function () { CS.toast("Avaliação aprovada! A cliente já pode agendar o serviço final."); carregarHoje(); })
            .catch(function (e) { b.disabled = false; CS.toast(e.message, "erro"); });
        });
      });
    }).catch(function (e) {
      el.innerHTML = CS.erroHTML(e.message, true);
      CS.ligarRetry(el, carregarHoje);
    });
  }

  CS.$("#hoje-data").value = estado.dataHoje;
  CS.$("#hoje-data").addEventListener("change", function () {
    estado.dataHoje = this.value || CS.hojeISO(0);
    carregarHoje();
  });
  CS.$("#btn-hoje-hoje").addEventListener("click", function () {
    estado.dataHoje = CS.hojeISO(0);
    CS.$("#hoje-data").value = estado.dataHoje;
    carregarHoje();
  });

  /* Concluir atendimento: fotos + orientações + consentimento */
  function lerFoto(inputFile, inputUrl, previaEl, destino) {
    var arquivo = inputFile.files && inputFile.files[0];
    if (arquivo) {
      var leitor = new FileReader();
      leitor.onload = function () {
        destino.valor = leitor.result;
        previaEl.innerHTML = '<img src="' + leitor.result + '" alt="Prévia da foto" style="border-radius:12px;max-height:180px">';
      };
      leitor.readAsDataURL(arquivo);
    } else if (inputUrl.value.trim()) {
      destino.valor = inputUrl.value.trim();
      previaEl.innerHTML = '<img src="' + CS.esc(destino.valor) + '" alt="Prévia da foto" style="border-radius:12px;max-height:180px">';
    } else {
      destino.valor = "";
      previaEl.innerHTML = "";
    }
  }

  function abrirConcluir(ag) {
    var fotos = { antes: { valor: "" }, depois: { valor: "" } };
    abrirModal(
      "<h3>Concluir atendimento</h3>" +
      '<p class="passo-sub">' + CS.esc(nomeCliente(ag)) + " · " + CS.esc(nomeServicoAg(ag)) + " · " + CS.esc(CS.fmtDataHora(ag.inicio)) + "</p>" +
      '<div id="concluir-erro"></div>' +
      '<div class="campo"><label for="cc-foto-antes-arquivo">Foto de antes (arquivo)</label>' +
      '<input type="file" id="cc-foto-antes-arquivo" accept="image/*"></div>' +
      '<div class="campo"><label for="cc-foto-antes-url">…ou endereço da foto de antes</label>' +
      '<input type="url" id="cc-foto-antes-url" placeholder="https://…"><div id="cc-previa-antes"></div></div>' +
      '<div class="campo"><label for="cc-foto-depois-arquivo">Foto de depois (arquivo)</label>' +
      '<input type="file" id="cc-foto-depois-arquivo" accept="image/*"></div>' +
      '<div class="campo"><label for="cc-foto-depois-url">…ou endereço da foto de depois</label>' +
      '<input type="url" id="cc-foto-depois-url" placeholder="https://…"><div id="cc-previa-depois"></div></div>' +
      '<div class="campo"><label for="cc-orientacoes">Orientações para a cliente</label>' +
      '<textarea id="cc-orientacoes" placeholder="Ex.: lavar com shampoo sem sal, dormir com touca de cetim, voltar em 45 dias…"></textarea></div>' +
      '<div class="campo"><label for="cc-garantia">Garantia (dias)</label>' +
      '<input type="number" id="cc-garantia" min="0" step="1" inputmode="numeric" placeholder="Ex.: 30"></div>' +
      '<label class="check-grande"><input type="checkbox" id="cc-consentimento">' +
      '<span><span class="check-grande__titulo">A cliente autorizou o uso das fotos</span>' +
      '<span class="check-grande__meta" style="display:block">Consentimento para usar o antes/depois no site e nas redes sociais.</span></span></label>' +
      '<div class="modal__acoes"><button type="button" class="btn" id="cc-salvar">Concluir e salvar ficha</button>' +
      '<button type="button" class="btn btn--contorno" id="cc-cancelar">Voltar</button></div>'
    );

    var fa = CS.$("#cc-foto-antes-arquivo"), fau = CS.$("#cc-foto-antes-url");
    var fd = CS.$("#cc-foto-depois-arquivo"), fdu = CS.$("#cc-foto-depois-url");
    fa.addEventListener("change", function () { lerFoto(fa, fau, CS.$("#cc-previa-antes"), fotos.antes); });
    fau.addEventListener("change", function () { lerFoto(fa, fau, CS.$("#cc-previa-antes"), fotos.antes); });
    fd.addEventListener("change", function () { lerFoto(fd, fdu, CS.$("#cc-previa-depois"), fotos.depois); });
    fdu.addEventListener("change", function () { lerFoto(fd, fdu, CS.$("#cc-previa-depois"), fotos.depois); });
    CS.$("#cc-cancelar").addEventListener("click", fecharModal);

    CS.$("#cc-salvar").addEventListener("click", function () {
      var btn = this;
      var payload = {
        orientacoes: CS.$("#cc-orientacoes").value.trim(),
        consentimento: CS.$("#cc-consentimento").checked
      };
      var garantia = CS.$("#cc-garantia").value;
      if (garantia !== "") payload.garantia_dias = Number(garantia);
      if (fotos.antes.valor) {
        payload.foto_antes = fotos.antes.valor;
        if (fotos.antes.valor.indexOf("http") === 0) payload.foto_antes_url = fotos.antes.valor;
      }
      if (fotos.depois.valor) {
        payload.foto_depois = fotos.depois.valor;
        if (fotos.depois.valor.indexOf("http") === 0) payload.foto_depois_url = fotos.depois.valor;
      }
      btn.disabled = true;
      btn.textContent = "Salvando…";
      adminApi("/api/admin/agendamentos/" + encodeURIComponent(ag.id) + "/concluir", { method: "POST", body: payload })
        .then(function (resp) {
          fecharModal();
          var materialTxt = resp && resp.material
            ? (resp.material.baixado
              ? " Material baixado do estoque: " + resp.material.produto_nome + " ×" + resp.material.quantidade + "."
              : " Material registrado na ficha (" + resp.material.produto_nome + ").")
            : "";
          CS.toast("Atendimento concluído! Ficha salva e pós-atendimento agendado." + materialTxt);
          carregarHoje();
        })
        .catch(function (e) {
          btn.disabled = false;
          btn.textContent = "Concluir e salvar ficha";
          CS.$("#concluir-erro").innerHTML = CS.erroHTML(e.message, false);
        });
    });
  }

  /* ---------- Serviços + Categorias ---------- */
  function nomeCategoria(id) {
    var c = estado.categorias.filter(function (x) { return String(x.id) === String(id); })[0];
    return c ? c.nome : "Sem categoria";
  }

  function carregarServicos() {
    var el = CS.$("#servicos-lista");
    el.innerHTML = CS.carregandoHTML("Carregando serviços…");
    Promise.all([
      adminApi("/api/admin/servicos"),
      adminApi("/api/admin/categorias").catch(function () { return []; })
    ]).then(function (res) {
      estado.servicos = CS.asArray(res[0] && (res[0].servicos || res[0])).map(CS.normServico);
      estado.categorias = CS.asArray(res[1] && (res[1].categorias || res[1]));
      renderServicos();
      renderCategorias();
      preencherSelectCategorias();
    }).catch(function (e) {
      el.innerHTML = CS.erroHTML(e.message, true);
      CS.ligarRetry(el, carregarServicos);
    });
  }

  function renderServicos() {
    var el = CS.$("#servicos-lista");
    if (!estado.servicos.length) {
      el.innerHTML = '<div class="vazio">Nenhum serviço cadastrado ainda. Toque em “Novo serviço” e cadastre o primeiro em menos de 1 minuto.</div>';
      return;
    }
    el.innerHTML = '<div class="lista-itens">' + estado.servicos.map(function (s) {
      return '<article class="item-linha"><div class="item-linha__corpo">' +
        "<h3>" + CS.esc(s.nome) + "</h3>" +
        '<p class="texto-suave">' + CS.esc(nomeCategoria(s.categoria_id)) +
        (s.preco_a_partir_de != null ? " · a partir de " + CS.fmtBRL(s.preco_a_partir_de) : "") +
        " · " + CS.fmtDur(s.duracao_min) + "</p>" +
        (s.precisa_avaliacao ? '<span class="etiqueta etiqueta--aviso">Precisa de avaliação</span> ' : "") +
        (s.ativo ? "" : '<span class="etiqueta etiqueta--erro">Inativo</span>') +
        '</div><div class="item-linha__acoes">' +
        '<label class="interruptor"><input type="checkbox" data-toggle-site="' + CS.esc(s.id) + '"' + (s.mostrar_site ? " checked" : "") + "> Site</label>" +
        '<label class="interruptor"><input type="checkbox" data-toggle-whats="' + CS.esc(s.id) + '"' + (s.mostrar_whatsapp ? " checked" : "") + "> WhatsApp</label>" +
        '<button type="button" class="btn btn--contorno btn--pequeno" data-editar="' + CS.esc(s.id) + '">Editar</button>' +
        '<button type="button" class="btn btn--contorno btn--pequeno" data-duplicar="' + CS.esc(s.id) + '">Duplicar</button>' +
        "</div></article>";
    }).join("") + "</div>";

    function ligarToggle(seletor, campo) {
      CS.$$(seletor, el).forEach(function (input) {
        input.addEventListener("change", function () {
          var id = input.getAttribute(seletor === "[data-toggle-site]" ? "data-toggle-site" : "data-toggle-whats");
          var corpo = {};
          corpo[campo] = input.checked;
          input.disabled = true;
          adminApi("/api/admin/servicos/" + encodeURIComponent(id), { method: "PATCH", body: corpo })
            .then(function () {
              input.disabled = false;
              CS.toast(input.checked ? "Serviço visível." : "Serviço ocultado.");
            })
            .catch(function (e) {
              input.disabled = false;
              input.checked = !input.checked;
              CS.toast(e.message, "erro");
            });
        });
      });
    }
    ligarToggle("[data-toggle-site]", "mostrar_site");
    ligarToggle("[data-toggle-whats]", "mostrar_whatsapp");

    CS.$$("[data-editar]", el).forEach(function (b) {
      b.addEventListener("click", function () {
        var s = estado.servicos.filter(function (x) { return String(x.id) === b.getAttribute("data-editar"); })[0];
        if (s) { editarServico(s); trocarAba("novo"); }
      });
    });
    CS.$$("[data-duplicar]", el).forEach(function (b) {
      b.addEventListener("click", function () {
        b.disabled = true;
        adminApi("/api/admin/servicos/" + encodeURIComponent(b.getAttribute("data-duplicar")) + "/duplicar", { method: "POST", body: {} })
          .then(function () { CS.toast("Serviço duplicado! Ajuste o nome e os preços."); carregarServicos(); })
          .catch(function (e) { b.disabled = false; CS.toast(e.message, "erro"); });
      });
    });
  }

  function renderCategorias() {
    var el = CS.$("#categorias-lista");
    if (!estado.categorias.length) {
      el.innerHTML = '<div class="vazio">Nenhuma categoria ainda. Crie a primeira abaixo (ex.: Mega Hair).</div>';
      return;
    }
    el.innerHTML = '<div class="lista-itens">' + estado.categorias.map(function (c) {
      var qtd = estado.servicos.filter(function (s) { return String(s.categoria_id) === String(c.id); }).length;
      return '<article class="item-linha"><div class="item-linha__corpo"><strong>' + CS.esc(c.nome) + "</strong>" +
        ' <span class="texto-suave">· ' + qtd + (qtd === 1 ? " serviço" : " serviços") + '</span></div>' +
        '<div class="item-linha__acoes"><button type="button" class="btn btn--perigo btn--pequeno" data-excluir-cat="' + CS.esc(c.id) + '">Excluir</button></div></article>';
    }).join("") + "</div>";

    CS.$$("[data-excluir-cat]", el).forEach(function (b) {
      b.addEventListener("click", function () {
        if (!b.getAttribute("data-confirmando")) {
          b.setAttribute("data-confirmando", "1");
          b.textContent = "Confirmar exclusão?";
          setTimeout(function () { if (b.isConnected) { b.removeAttribute("data-confirmando"); b.textContent = "Excluir"; } }, 5000);
          return;
        }
        b.disabled = true;
        adminApi("/api/admin/categorias/" + encodeURIComponent(b.getAttribute("data-excluir-cat")), { method: "DELETE" })
          .then(function () { CS.toast("Categoria excluída."); carregarServicos(); })
          .catch(function (e) { b.disabled = false; CS.toast(e.message, "erro"); });
      });
    });
  }

  CS.$("#btn-nova-categoria").addEventListener("click", function () {
    var nome = CS.$("#nova-categoria-nome").value.trim();
    if (!nome) { CS.toast("Digite o nome da categoria.", "erro"); return; }
    var btn = this;
    btn.disabled = true;
    adminApi("/api/admin/categorias", { method: "POST", body: { nome: nome } })
      .then(function () {
        btn.disabled = false;
        CS.$("#nova-categoria-nome").value = "";
        CS.toast("Categoria criada!");
        carregarServicos();
      })
      .catch(function (e) { btn.disabled = false; CS.toast(e.message, "erro"); });
  });

  function preencherSelectCategorias() {
    var sel = CS.$("#sv-categoria");
    var atual = sel.value;
    sel.innerHTML = estado.categorias.length
      ? estado.categorias.map(function (c) { return '<option value="' + CS.esc(c.id) + '">' + CS.esc(c.nome) + "</option>"; }).join("")
      : '<option value="">Crie uma categoria na aba Serviços</option>';
    if (atual) sel.value = atual;
  }

  /* ---------- Novo serviço (1 tela) ---------- */
  function gradePadrao() {
    return {
      gramas: [100, 150, 200, 250, 300, 350],
      linhas: [
        { comprimento: "60/65/70 cm", precos: ["", "", "", "", "", ""] },
        { comprimento: "75/80 cm", precos: ["", "", "", "", "", ""] }
      ]
    };
  }

  function renderGrade() {
    var t = CS.$("#grade-editor");
    var g = estado.grade;
    var head = "<tr><th>Comprimento \\ Gramas</th>" + g.gramas.map(function (gr, i) {
      return '<th><input class="rotulo" data-gramas-rotulo="' + i + '" value="' + gr + '" inputmode="numeric" aria-label="Gramas da coluna ' + (i + 1) + '"></th>';
    }).join("") + "</tr>";
    var rows = g.linhas.map(function (linha, li) {
      return "<tr><td><input class=\"rotulo\" data-comprimento-rotulo=\"" + li + '" value="' + CS.esc(linha.comprimento) + '" aria-label="Comprimento da linha ' + (li + 1) + '"></td>' +
        linha.precos.map(function (p, ci) {
          return '<td class="' + (p !== "" ? "celula-preenchida" : "") + '"><input type="number" min="0" step="0.01" inputmode="decimal" data-preco="' + li + ":" + ci + '" value="' + CS.esc(p) + '" placeholder="R$" aria-label="Preço ' + CS.esc(linha.comprimento) + " " + g.gramas[ci] + ' g"></td>';
        }).join("") + "</tr>";
    }).join("");
    t.innerHTML = head + rows;

    CS.$$("[data-gramas-rotulo]", t).forEach(function (input) {
      input.addEventListener("change", function () {
        var v = Number(input.value);
        if (v > 0) estado.grade.gramas[Number(input.getAttribute("data-gramas-rotulo"))] = v;
        renderGrade();
      });
    });
    CS.$$("[data-comprimento-rotulo]", t).forEach(function (input) {
      input.addEventListener("change", function () {
        estado.grade.linhas[Number(input.getAttribute("data-comprimento-rotulo"))].comprimento = input.value;
      });
    });
    CS.$$("[data-preco]", t).forEach(function (input) {
      input.addEventListener("input", function () {
        var p = input.getAttribute("data-preco").split(":");
        estado.grade.linhas[Number(p[0])].precos[Number(p[1])] = input.value;
        input.closest("td").classList.toggle("celula-preenchida", input.value !== "");
      });
    });
  }

  CS.$("#btn-grade-linha").addEventListener("click", function () {
    estado.grade.linhas.push({ comprimento: "", precos: estado.grade.gramas.map(function () { return ""; }) });
    renderGrade();
  });

  function linhaAjusteHTML(a) {
    a = a || { rotulo: "", preco: "", duracao_min: "" };
    return '<div class="ajuste-linha"><div><label>Rótulo</label><input type="text" data-aj-rotulo value="' + CS.esc(a.rotulo) + '" placeholder="Ex.: 2 tubos"></div>' +
      '<div><label>Preço (R$)</label><input type="number" data-aj-preco min="0" step="0.01" inputmode="decimal" value="' + CS.esc(a.preco) + '" placeholder="Ex.: 120"></div>' +
      '<div><label>Duração (min)</label><input type="number" data-aj-duracao min="0" step="5" inputmode="numeric" value="' + CS.esc(a.duracao_min) + '" placeholder="Ex.: 60"></div>' +
      '<button type="button" class="btn btn--perigo btn--pequeno" data-aj-remover>Remover</button></div>';
  }

  function ligarRemoverAjustes(raiz) {
    CS.$$("[data-aj-remover]", raiz).forEach(function (b) {
      b.addEventListener("click", function () { b.closest(".ajuste-linha").remove(); });
    });
  }

  CS.$("#btn-ajuste-add").addEventListener("click", function () {
    var lista = CS.$("#sv-ajustes-lista");
    lista.insertAdjacentHTML("beforeend", linhaAjusteHTML());
    ligarRemoverAjustes(lista);
  });

  function lerAjustes(raiz) {
    return CS.$$(".ajuste-linha", raiz).map(function (linha, i) {
      return {
        rotulo: CS.$("[data-aj-rotulo]", linha).value.trim(),
        preco: Number(CS.$("[data-aj-preco]", linha).value) || 0,
        duracao_min: Number(CS.$("[data-aj-duracao]", linha).value) || 0,
        ordem: i
      };
    }).filter(function (a) { return a.rotulo; });
  }

  function definirTipoPreco(tipo) {
    estado.tipoPreco = tipo;
    CS.$$("[data-tipo-preco]").forEach(function (b) {
      b.classList.toggle("selecionado", b.getAttribute("data-tipo-preco") === tipo);
    });
    CS.$("#sv-bloco-grade").classList.toggle("oculto", tipo !== "grade");
    CS.$("#sv-bloco-fixo").classList.toggle("oculto", tipo !== "fixo");
    CS.$("#sv-bloco-ajustes").classList.toggle("oculto", tipo !== "ajustes");
  }

  CS.$$("[data-tipo-preco]").forEach(function (b) {
    b.addEventListener("click", function () { definirTipoPreco(b.getAttribute("data-tipo-preco")); });
  });

  CS.$("#sv-sinal-tipo").addEventListener("change", function () {
    CS.$("#sv-sinal-valor-campo").classList.toggle("oculto", this.value === "nenhum");
  });
  CS.$("#sv-sinal-valor-campo").classList.add("oculto");

  CS.$("#sv-foto").addEventListener("change", function () {
    var url = this.value.trim();
    CS.$("#sv-foto-previa").innerHTML = url
      ? '<img src="' + CS.esc(url) + '" alt="Prévia da foto do serviço" style="border-radius:12px;max-height:200px;margin-bottom:12px">'
      : "";
  });

  function renderOpcionaisDoServico(selecionados) {
    var el = CS.$("#sv-opcionais-lista");
    if (!estado.opcionais.length) {
      el.innerHTML = '<p class="texto-suave">Nenhum opcional cadastrado ainda. Crie na aba “Opcionais” e volte aqui.</p>';
      return;
    }
    el.innerHTML = estado.opcionais.map(function (o) {
      var marcado = selecionados && selecionados.some(function (id) { return String(id) === String(o.id); });
      return '<label class="check-grande' + (marcado ? " selecionado" : "") + '">' +
        '<input type="checkbox" data-sv-opcional="' + CS.esc(o.id) + '"' + (marcado ? " checked" : "") + ">" +
        '<span><span class="check-grande__titulo">' + CS.esc(o.nome) + "</span></span>" +
        '<span class="check-grande__preco">+' + CS.fmtBRL(o.preco) + "<small>+" + CS.fmtDur(o.duracao_min) + "</small></span></label>";
    }).join("");
    CS.$$("[data-sv-opcional]", el).forEach(function (input) {
      input.addEventListener("change", function () {
        input.closest(".check-grande").classList.toggle("selecionado", input.checked);
      });
    });
  }

  function prepararFormServico() {
    if (!estado.categorias.length && !estado.servicos.length) {
      carregarServicos();
    }
    preencherSelectCategorias();
    if (!estado.opcionais.length) {
      adminApi("/api/admin/opcionais").then(function (raw) {
        estado.opcionais = CS.asArray(raw && (raw.opcionais || raw)).map(CS.normOpcional);
        renderOpcionaisDoServico(servicoEmEdicaoOpcionais());
      }).catch(function () { renderOpcionaisDoServico([]); });
    } else {
      renderOpcionaisDoServico(servicoEmEdicaoOpcionais());
    }
    renderMaterialERecomendados();
    if (!CS.$("#grade-editor").innerHTML) {
      estado.grade = gradePadrao();
      renderGrade();
    }
    if (!CS.$("#sv-ajustes-lista").children.length) {
      CS.$("#sv-ajustes-lista").innerHTML = linhaAjusteHTML();
      ligarRemoverAjustes(CS.$("#sv-ajustes-lista"));
    }
  }

  function servicoEmEdicaoOpcionais() {
    if (!estado.editandoServicoId) return [];
    var s = estado.servicos.filter(function (x) { return String(x.id) === String(estado.editandoServicoId); })[0];
    if (!s) return [];
    /* O Admin devolve opcionais_ids (ids ligados); o catálogo público, objetos. */
    if (s.bruto && Array.isArray(s.bruto.opcionais_ids)) return s.bruto.opcionais_ids;
    return s.opcionais.map(function (o) { return o.id; });
  }

  function servicoEmEdicao() {
    if (!estado.editandoServicoId) return null;
    return estado.servicos.filter(function (x) { return String(x.id) === String(estado.editandoServicoId); })[0] || null;
  }

  /* Material da loja + produtos recomendados (Etapa 4) */
  var produtosLojaCache = null;
  function carregarProdutosLojaAdmin() {
    if (produtosLojaCache) return Promise.resolve(produtosLojaCache);
    return adminApi("/api/admin/loja/produtos").then(function (raw) {
      produtosLojaCache = CS.asArray(raw && (raw.produtos || raw));
      return produtosLojaCache;
    });
  }

  function renderMaterialERecomendados() {
    var s = servicoEmEdicao();
    var bruto = s && s.bruto ? s.bruto : {};
    carregarProdutosLojaAdmin().then(function (produtos) {
      var selProduto = CS.$("#sv-material-produto");
      var selVariante = CS.$("#sv-material-variante");
      selProduto.innerHTML = '<option value="">Sem material vinculado</option>' + produtos.map(function (p) {
        return '<option value="' + CS.esc(p.id) + '">' + CS.esc(p.nome) + (p.origem === "aliexpress" ? " (importado)" : "") + "</option>";
      }).join("");
      selProduto.value = bruto.material_produto_id || "";
      function preencherVariantes() {
        var produto = produtos.filter(function (p) { return String(p.id) === String(selProduto.value); })[0];
        var variantes = produto ? (produto.variantes || []) : [];
        selVariante.innerHTML = '<option value="">Produto inteiro (sem variante)</option>' + variantes.map(function (v) {
          return '<option value="' + CS.esc(v.id) + '">' + CS.esc(v.nome) + " (estoque: " + v.estoque + ")</option>";
        }).join("");
        selVariante.value = bruto.material_variante_id || "";
      }
      preencherVariantes();
      selProduto.onchange = preencherVariantes;
      CS.$("#sv-material-qtd").value = bruto.material_qtd || 1;

      var recomendados = bruto.produtos_recomendados_ids || [];
      CS.$("#sv-recomendados-lista").innerHTML = produtos.length
        ? produtos.map(function (p) {
            var marcado = recomendados.some(function (id) { return String(id) === String(p.id); });
            return '<label class="check-grande' + (marcado ? " selecionado" : "") + '">' +
              '<input type="checkbox" data-sv-recomendado="' + CS.esc(p.id) + '"' + (marcado ? " checked" : "") + ">" +
              '<span><span class="check-grande__titulo">' + CS.esc(p.nome) + "</span></span>" +
              '<span class="check-grande__preco">' + CS.fmtBRL(p.preco) + "</span></label>";
          }).join("")
        : '<p class="texto-suave">Nenhum produto na loja ainda. Cadastre em Loja · Produtos.</p>';
      CS.$$("[data-sv-recomendado]").forEach(function (input) {
        input.addEventListener("change", function () {
          input.closest(".check-grande").classList.toggle("selecionado", input.checked);
        });
      });
    }).catch(function () {
      CS.$("#sv-recomendados-lista").innerHTML = '<p class="texto-suave">Não foi possível carregar os produtos da loja agora.</p>';
    });
  }

  function limparFormServico() {
    estado.editandoServicoId = null;
    CS.$("#titulo-novo").textContent = "Novo serviço";
    CS.$("#btn-salvar-servico").textContent = "Salvar serviço";
    CS.$("#form-servico").reset();
    CS.$("#sv-duracao").value = 60;
    CS.$("#sv-site").checked = true;
    CS.$("#sv-whatsapp").checked = true;
    CS.$("#sv-ativo").checked = true;
    CS.$("#sv-sinal-valor-campo").classList.add("oculto");
    CS.$("#sv-foto-previa").innerHTML = "";
    CS.$("#servico-erro").innerHTML = "";
    estado.grade = gradePadrao();
    renderGrade();
    CS.$("#sv-ajustes-lista").innerHTML = linhaAjusteHTML();
    ligarRemoverAjustes(CS.$("#sv-ajustes-lista"));
    definirTipoPreco("grade");
    renderOpcionaisDoServico([]);
    preencherSelectCategorias();
  }

  CS.$("#btn-limpar-servico").addEventListener("click", limparFormServico);

  function editarServico(s) {
    limparFormServico();
    estado.editandoServicoId = s.id;
    CS.$("#titulo-novo").textContent = "Editar serviço";
    CS.$("#btn-salvar-servico").textContent = "Salvar alterações";
    CS.$("#sv-nome").value = s.nome;
    CS.$("#sv-categoria").value = s.categoria_id;
    CS.$("#sv-descricao").value = s.descricao;
    CS.$("#sv-foto").value = s.foto_url;
    CS.$("#sv-foto").dispatchEvent(new Event("change"));
    CS.$("#sv-duracao").value = s.duracao_min;
    CS.$("#sv-sinal-tipo").value = s.sinal_tipo;
    CS.$("#sv-sinal-valor").value = s.sinal_valor || "";
    CS.$("#sv-sinal-valor-campo").classList.toggle("oculto", s.sinal_tipo === "nenhum");
    CS.$("#sv-avaliacao").checked = s.precisa_avaliacao;
    CS.$("#sv-retorno").value = s.retorno_dias == null ? "" : s.retorno_dias;
    CS.$("#sv-garantia").value = s.garantia_dias == null ? "" : s.garantia_dias;
    CS.$("#sv-site").checked = s.mostrar_site;
    CS.$("#sv-whatsapp").checked = s.mostrar_whatsapp;
    CS.$("#sv-ativo").checked = s.ativo;

    if (s.tipo_preco === "grade") {
      var gramas = [];
      var comprimentos = [];
      s.grade.forEach(function (g) {
        if (gramas.indexOf(g.gramas) === -1) gramas.push(g.gramas);
        if (comprimentos.indexOf(g.comprimento) === -1) comprimentos.push(g.comprimento);
      });
      gramas.sort(function (a, b) { return a - b; });
      estado.grade = {
        gramas: gramas,
        linhas: comprimentos.map(function (comp) {
          return {
            comprimento: comp,
            precos: gramas.map(function (gr) {
              var cell = s.grade.filter(function (g) { return g.comprimento === comp && g.gramas === gr; })[0];
              return cell ? String(cell.preco) : "";
            })
          };
        })
      };
      renderGrade();
    } else if (s.tipo_preco === "ajustes") {
      CS.$("#sv-ajustes-lista").innerHTML = s.ajustes.map(function (a) {
        return linhaAjusteHTML({ rotulo: a.rotulo, preco: a.preco, duracao_min: a.duracao_min });
      }).join("");
      ligarRemoverAjustes(CS.$("#sv-ajustes-lista"));
    } else {
      CS.$("#sv-preco-base").value = s.preco_base == null ? "" : s.preco_base;
      CS.$("#sv-preco-tipo").value = s.preco_tipo || "fixo";
    }
    definirTipoPreco(s.tipo_preco);
  }

  CS.$("#form-servico").addEventListener("submit", function (e) {
    e.preventDefault();
    var erroEl = CS.$("#servico-erro");
    function falhar(msg) { erroEl.innerHTML = CS.erroHTML(msg, false); window.scrollTo({ top: 0, behavior: "smooth" }); }

    var nome = CS.$("#sv-nome").value.trim();
    var categoriaId = CS.$("#sv-categoria").value;
    if (!nome) return falhar("Dê um nome ao serviço.");
    if (!categoriaId) return falhar("Escolha uma categoria (crie uma na aba Serviços, se precisar).");

    var payload = {
      nome: nome,
      categoria_id: categoriaId,
      descricao: CS.$("#sv-descricao").value.trim(),
      foto_url: CS.$("#sv-foto").value.trim() || null,
      duracao_min: Number(CS.$("#sv-duracao").value) || 60,
      sinal_tipo: CS.$("#sv-sinal-tipo").value,
      sinal_valor: CS.$("#sv-sinal-tipo").value === "nenhum" ? 0 : (Number(CS.$("#sv-sinal-valor").value) || 0),
      precisa_avaliacao: CS.$("#sv-avaliacao").checked,
      retorno_dias: CS.$("#sv-retorno").value === "" ? null : Number(CS.$("#sv-retorno").value),
      garantia_dias: CS.$("#sv-garantia").value === "" ? null : Number(CS.$("#sv-garantia").value),
      mostrar_site: CS.$("#sv-site").checked,
      mostrar_whatsapp: CS.$("#sv-whatsapp").checked,
      ativo: CS.$("#sv-ativo").checked,
      opcionais_ids: CS.$$("[data-sv-opcional]:checked").map(function (i) { return i.getAttribute("data-sv-opcional"); }),
      material_produto_id: CS.$("#sv-material-produto").value || null,
      material_variante_id: CS.$("#sv-material-produto").value ? (CS.$("#sv-material-variante").value || null) : null,
      material_qtd: Number(CS.$("#sv-material-qtd").value) || 1,
      produtos_recomendados_ids: CS.$$("[data-sv-recomendado]:checked").map(function (i) { return i.getAttribute("data-sv-recomendado"); })
    };

    if (estado.tipoPreco === "grade") {
      var grade = [];
      estado.grade.linhas.forEach(function (linha) {
        linha.precos.forEach(function (p, ci) {
          var preco = Number(String(p).replace(",", "."));
          if (p !== "" && preco > 0 && linha.comprimento.trim()) {
            grade.push({ comprimento: linha.comprimento.trim(), gramas: estado.grade.gramas[ci], preco: preco });
          }
        });
      });
      if (!grade.length) return falhar("Preencha pelo menos um preço na grade.");
      payload.grade = grade;
      payload.preco_base = null;
      payload.preco_tipo = "a_partir_de";
      payload.ajustes = [];
    } else if (estado.tipoPreco === "ajustes") {
      var ajustes = lerAjustes(CS.$("#sv-ajustes-lista"));
      if (!ajustes.length) return falhar("Adicione pelo menos uma opção com rótulo e preço.");
      payload.ajustes = ajustes;
      payload.grade = [];
      payload.preco_base = null;
      payload.preco_tipo = "a_partir_de";
    } else {
      var precoBase = Number(CS.$("#sv-preco-base").value);
      if (!(precoBase > 0)) return falhar("Informe o preço do serviço.");
      payload.preco_base = precoBase;
      payload.preco_tipo = CS.$("#sv-preco-tipo").value;
      payload.grade = [];
      payload.ajustes = [];
    }

    erroEl.innerHTML = "";
    var btn = CS.$("#btn-salvar-servico");
    btn.disabled = true;
    btn.textContent = "Salvando…";
    var req = estado.editandoServicoId
      ? adminApi("/api/admin/servicos/" + encodeURIComponent(estado.editandoServicoId), { method: "PUT", body: payload })
      : adminApi("/api/admin/servicos", { method: "POST", body: payload });
    req.then(function () {
      btn.disabled = false;
      CS.toast(estado.editandoServicoId ? "Serviço atualizado!" : "Serviço criado e já publicado!");
      limparFormServico();
      trocarAba("servicos");
    }).catch(function (e2) {
      btn.disabled = false;
      btn.textContent = estado.editandoServicoId ? "Salvar alterações" : "Salvar serviço";
      falhar(e2.message);
    });
  });

  /* ---------- Opcionais ---------- */
  function carregarOpcionais() {
    var el = CS.$("#opcionais-lista");
    el.innerHTML = CS.carregandoHTML("Carregando opcionais…");
    adminApi("/api/admin/opcionais").then(function (raw) {
      estado.opcionais = CS.asArray(raw && (raw.opcionais || raw)).map(CS.normOpcional);
      renderOpcionais();
    }).catch(function (e) {
      el.innerHTML = CS.erroHTML(e.message, true);
      CS.ligarRetry(el, carregarOpcionais);
    });
  }

  function renderOpcionais() {
    var el = CS.$("#opcionais-lista");
    if (!estado.opcionais.length) {
      el.innerHTML = '<div class="vazio">Nenhum opcional cadastrado. Crie o primeiro abaixo (ex.: Retirada do mega atual).</div>';
      return;
    }
    el.innerHTML = '<div class="lista-itens">' + estado.opcionais.map(function (o) {
      return '<article class="item-linha"><div class="item-linha__corpo"><h3>' + CS.esc(o.nome) + "</h3>" +
        '<p class="texto-suave">+' + CS.fmtBRL(o.preco) + " · +" + CS.fmtDur(o.duracao_min) +
        (o.ajustes.length ? " · " + o.ajustes.length + (o.ajustes.length === 1 ? " opção de quantidade" : " opções de quantidade") : "") + "</p>" +
        (o.ativo ? "" : '<span class="etiqueta etiqueta--erro">Inativo</span>') +
        '</div><div class="item-linha__acoes">' +
        '<button type="button" class="btn btn--contorno btn--pequeno" data-op-editar="' + CS.esc(o.id) + '">Editar</button>' +
        '<button type="button" class="btn btn--perigo btn--pequeno" data-op-excluir="' + CS.esc(o.id) + '">Excluir</button>' +
        "</div></article>";
    }).join("") + "</div>";

    CS.$$("[data-op-editar]", el).forEach(function (b) {
      b.addEventListener("click", function () {
        var o = estado.opcionais.filter(function (x) { return String(x.id) === b.getAttribute("data-op-editar"); })[0];
        if (o) editarOpcional(o);
      });
    });
    CS.$$("[data-op-excluir]", el).forEach(function (b) {
      b.addEventListener("click", function () {
        if (!b.getAttribute("data-confirmando")) {
          b.setAttribute("data-confirmando", "1");
          b.textContent = "Confirmar exclusão?";
          setTimeout(function () { if (b.isConnected) { b.removeAttribute("data-confirmando"); b.textContent = "Excluir"; } }, 5000);
          return;
        }
        b.disabled = true;
        adminApi("/api/admin/opcionais/" + encodeURIComponent(b.getAttribute("data-op-excluir")), { method: "DELETE" })
          .then(function () { CS.toast("Opcional excluído."); carregarOpcionais(); })
          .catch(function (e) { b.disabled = false; CS.toast(e.message, "erro"); });
      });
    });
  }

  function limparFormOpcional() {
    estado.editandoOpcionalId = null;
    CS.$("#titulo-form-opcional").textContent = "Novo opcional";
    CS.$("#btn-salvar-opcional").textContent = "Salvar opcional";
    CS.$("#form-opcional").reset();
    CS.$("#op-ativo").checked = true;
    CS.$("#opcional-erro").innerHTML = "";
    CS.$("#op-ajustes-lista").innerHTML = "";
  }

  function editarOpcional(o) {
    limparFormOpcional();
    estado.editandoOpcionalId = o.id;
    CS.$("#titulo-form-opcional").textContent = "Editar opcional";
    CS.$("#btn-salvar-opcional").textContent = "Salvar alterações";
    CS.$("#op-nome").value = o.nome;
    CS.$("#op-descricao").value = o.descricao;
    CS.$("#op-preco").value = o.preco;
    CS.$("#op-duracao").value = o.duracao_min;
    CS.$("#op-ativo").checked = o.ativo;
    CS.$("#op-ajustes-lista").innerHTML = o.ajustes.map(function (a) {
      return linhaAjusteHTML({ rotulo: a.rotulo, preco: a.preco, duracao_min: a.duracao_min });
    }).join("");
    ligarRemoverAjustes(CS.$("#op-ajustes-lista"));
    CS.$("#form-opcional").scrollIntoView({ behavior: "smooth" });
  }

  CS.$("#btn-op-ajuste-add").addEventListener("click", function () {
    var lista = CS.$("#op-ajustes-lista");
    lista.insertAdjacentHTML("beforeend", linhaAjusteHTML());
    ligarRemoverAjustes(lista);
  });
  CS.$("#btn-limpar-opcional").addEventListener("click", limparFormOpcional);

  CS.$("#form-opcional").addEventListener("submit", function (e) {
    e.preventDefault();
    var erroEl = CS.$("#opcional-erro");
    var nome = CS.$("#op-nome").value.trim();
    if (!nome) { erroEl.innerHTML = CS.erroHTML("Dê um nome ao opcional.", false); return; }
    var payload = {
      nome: nome,
      descricao: CS.$("#op-descricao").value.trim(),
      preco: Number(CS.$("#op-preco").value) || 0,
      duracao_min: Number(CS.$("#op-duracao").value) || 0,
      ativo: CS.$("#op-ativo").checked,
      ajustes: lerAjustes(CS.$("#op-ajustes-lista"))
    };
    erroEl.innerHTML = "";
    var btn = CS.$("#btn-salvar-opcional");
    btn.disabled = true;
    btn.textContent = "Salvando…";
    var req = estado.editandoOpcionalId
      ? adminApi("/api/admin/opcionais/" + encodeURIComponent(estado.editandoOpcionalId), { method: "PUT", body: payload })
      : adminApi("/api/admin/opcionais", { method: "POST", body: payload });
    req.then(function () {
      btn.disabled = false;
      CS.toast(estado.editandoOpcionalId ? "Opcional atualizado!" : "Opcional criado! Agora ligue nos serviços.");
      limparFormOpcional();
      carregarOpcionais();
    }).catch(function (e2) {
      btn.disabled = false;
      btn.textContent = estado.editandoOpcionalId ? "Salvar alterações" : "Salvar opcional";
      erroEl.innerHTML = CS.erroHTML(e2.message, false);
    });
  });

  /* ---------- Clientes ---------- */
  function carregarClientes() {
    var el = CS.$("#clientes-lista");
    el.innerHTML = CS.carregandoHTML("Carregando clientes…");
    adminApi("/api/admin/clientes").then(function (raw) {
      estado.clientes = CS.asArray(raw && (raw.clientes || raw));
      renderClientes();
    }).catch(function (e) {
      el.innerHTML = CS.erroHTML(e.message, true);
      CS.ligarRetry(el, carregarClientes);
    });
  }

  function renderClientes() {
    var el = CS.$("#clientes-lista");
    var busca = CS.$("#clientes-busca").value.trim().toLowerCase();
    var lista = estado.clientes.filter(function (c) {
      if (!busca) return true;
      return String(c.nome || "").toLowerCase().indexOf(busca) !== -1 ||
        String(c.telefone || "").replace(/\D/g, "").indexOf(busca.replace(/\D/g, "")) !== -1;
    });
    if (!lista.length) {
      el.innerHTML = '<div class="vazio">' + (estado.clientes.length ? "Nenhuma cliente encontrada para essa busca." : "Nenhuma cliente ainda. Elas aparecem aqui automaticamente no primeiro agendamento.") + "</div>";
      return;
    }
    el.innerHTML = '<div class="lista-itens">' + lista.map(function (c) {
      return '<article class="item-linha"><div class="item-linha__corpo"><h3>' + CS.esc(c.nome || "Cliente") + "</h3>" +
        '<p class="texto-suave">' + CS.esc(CS.fmtTelefone(c.telefone)) +
        (c.total_agendamentos != null ? " · " + c.total_agendamentos + (Number(c.total_agendamentos) === 1 ? " atendimento" : " atendimentos") : "") +
        (c.ultimo_atendimento ? " · último em " + CS.esc(CS.fmtData(c.ultimo_atendimento)) : "") + "</p></div>" +
        '<div class="item-linha__acoes">' +
        (c.telefone ? '<a class="btn btn--contorno btn--pequeno" href="https://wa.me/' + CS.telDigitos(c.telefone) + '" target="_blank" rel="noopener">WhatsApp</a>' : "") +
        '<button type="button" class="btn btn--pequeno" data-cliente="' + CS.esc(c.id) + '">Ver ficha</button>' +
        "</div></article>";
    }).join("") + "</div>";

    CS.$$("[data-cliente]", el).forEach(function (b) {
      b.addEventListener("click", function () { abrirCliente(b.getAttribute("data-cliente")); });
    });
  }

  CS.$("#clientes-busca").addEventListener("input", renderClientes);

  function abrirCliente(id) {
    var el = CS.$("#cliente-detalhe");
    el.innerHTML = CS.carregandoHTML("Carregando a ficha…");
    el.scrollIntoView({ behavior: "smooth" });
    adminApi("/api/admin/clientes/" + encodeURIComponent(id)).then(function (raw) {
      var c = (raw && (raw.cliente || raw)) || {};
      var ags = CS.asArray(raw && (raw.agendamentos || c.agendamentos));
      var fichas = CS.asArray(raw && (raw.fichas || c.fichas));
      var avaliacoes = CS.asArray(raw && (raw.avaliacoes || c.avaliacoes));

      var html = '<div class="resumo"><h3>Ficha de ' + CS.esc(c.nome || "cliente") + "</h3>" +
        "<p>" + CS.esc(CS.fmtTelefone(c.telefone)) +
        (c.telefone ? ' · <a href="https://wa.me/' + CS.telDigitos(c.telefone) + '" target="_blank" rel="noopener">Conversar no WhatsApp</a>' : "") + "</p>";

      html += "<h3>Histórico</h3>";
      if (ags.length) {
        html += '<div class="lista-itens">' + ags.map(function (ag) {
          return '<article class="item-linha"><div class="horario-badge">' + CS.esc(CS.fmtHora(ag.inicio)) +
            "<small>" + CS.esc(CS.fmtDataCurta(ag.inicio)) + "</small></div>" +
            '<div class="item-linha__corpo"><strong>' + CS.esc(nomeServicoAg(ag)) + "</strong>" +
            '<p class="texto-suave">' + (ag.preco_total != null ? CS.fmtBRL(ag.preco_total) : "") + "</p>" +
            statusEtiqueta(ag.status) + "</div></article>";
        }).join("") + "</div>";
      } else {
        html += '<p class="texto-suave">Sem atendimentos registrados.</p>';
      }

      if (fichas.length) {
        html += "<h3 class='mt-2'>Fichas técnicas</h3>" + fichas.map(function (f) {
          var antes = f.foto_antes_url || f.foto_antes || "";
          var depois = f.foto_depois_url || f.foto_depois || "";
          var ciencia = f.ciencia_em || (f.ciencia ? true : null);
          return '<article class="item-linha" style="flex-direction:column">' +
            '<p><strong>' + CS.esc(f.servico_nome || "Atendimento") + "</strong> · " + CS.esc(CS.fmtData(f.criado_em || f.data)) + "</p>" +
            ((antes || depois) ? '<div class="ficha-fotos">' +
              (antes ? '<figure><img src="' + CS.esc(antes) + '" alt="Foto antes"><figcaption>Antes</figcaption></figure>' : "") +
              (depois ? '<figure><img src="' + CS.esc(depois) + '" alt="Foto depois"><figcaption>Depois</figcaption></figure>' : "") + "</div>" : "") +
            (f.garantia_ate ? '<p><span class="etiqueta etiqueta--ok">Garantia até ' + CS.esc(CS.fmtData(f.garantia_ate)) + "</span></p>" : "") +
            (f.orientacoes ? '<p style="white-space:pre-wrap"><strong>Orientações:</strong> ' + CS.esc(f.orientacoes) + "</p>" : "") +
            "<p>" + (ciencia
              ? '<span class="etiqueta etiqueta--ok">Cliente confirmou as orientações' + (f.ciencia_em ? " em " + CS.esc(CS.fmtData(f.ciencia_em)) : "") + "</span>"
              : '<span class="etiqueta etiqueta--aviso">Ciência das orientações pendente</span>') +
            " " + (f.consentimento ? '<span class="etiqueta">Fotos autorizadas</span>' : '<span class="etiqueta etiqueta--erro">Sem autorização de fotos</span>') + "</p></article>";
        }).join("");
      }

      if (avaliacoes.length) {
        html += "<h3 class='mt-2'>Avaliações dela</h3>" + avaliacoes.map(function (av) {
          return '<p><span style="color:#e79a1e">' + "★".repeat(CS.num(av.nota)) + "</span> " +
            CS.esc(av.comentario || "") + ' <span class="texto-suave">(' + CS.esc(CS.fmtData(av.criado_em)) + ")</span></p>";
        }).join("");
      }

      html += '<p class="mt-2"><button type="button" class="btn btn--contorno" id="btn-fechar-ficha">Fechar ficha</button></p></div>';
      el.innerHTML = html;
      CS.$("#btn-fechar-ficha").addEventListener("click", function () { el.innerHTML = ""; });
    }).catch(function (e) {
      el.innerHTML = CS.erroHTML(e.message, true);
      CS.ligarRetry(el, function () { abrirCliente(id); });
    });
  }

  /* ---------- Lembretes ---------- */
  function tipoLembrete(t) {
    var mapa = {
      confirmacao: "Confirmação",
      "24h": "Lembrete 24h",
      lembrete_24h: "Lembrete 24h",
      "2h": "Lembrete 2h",
      lembrete_2h: "Lembrete 2h",
      retorno: "Retorno preventivo",
      retorno_preventivo: "Retorno preventivo",
      pos_atendimento: "Pós-atendimento",
      avaliacao: "Pedido de avaliação"
    };
    return mapa[t] || t || "Lembrete";
  }

  function carregarLembretes() {
    var el = CS.$("#lembretes-lista");
    el.innerHTML = CS.carregandoHTML("Carregando lembretes…");
    adminApi("/api/admin/lembretes").then(function (raw) {
      var lista = CS.asArray(raw && (raw.lembretes || raw));
      if (!lista.length) {
        el.innerHTML = '<div class="vazio">Nenhum lembrete na fila. Eles são criados automaticamente a cada agendamento.</div>';
        return;
      }
      lista.sort(function (a, b) { return String(a.agendado_para || a.criado_em).localeCompare(String(b.agendado_para || b.criado_em)); });
      el.innerHTML = '<div class="lista-itens">' + lista.map(function (l) {
        var pendente = !l.enviado_em && l.status !== "enviado";
        return '<article class="item-linha' + (pendente ? "" : "") + '"><div class="item-linha__corpo">' +
          "<h3>" + CS.esc(tipoLembrete(l.tipo)) + "</h3>" +
          '<p class="texto-suave">' + CS.esc(l.cliente_nome || (l.cliente && l.cliente.nome) || "Cliente") +
          (l.servico_nome ? " · " + CS.esc(l.servico_nome) : "") +
          (l.agendado_para ? " · enviar em " + CS.esc(CS.fmtDataHora(l.agendado_para)) : "") + "</p>" +
          (l.mensagem ? '<p class="previa-whats" style="margin:8px 0">' + CS.esc(l.mensagem) + "</p>" : "") +
          (pendente ? '<span class="etiqueta etiqueta--aviso">Na fila</span>' : '<span class="etiqueta etiqueta--ok">Enviado' + (l.enviado_em ? " em " + CS.esc(CS.fmtDataHora(l.enviado_em)) : "") + "</span>") +
          '</div><div class="item-linha__acoes">' +
          (pendente ? '<button type="button" class="btn btn--pequeno" data-enviar-lembrete="' + CS.esc(l.id) + '">Enviar agora</button>' : "") +
          "</div></article>";
      }).join("") + "</div>";

      CS.$$("[data-enviar-lembrete]", el).forEach(function (b) {
        b.addEventListener("click", function () {
          b.disabled = true;
          b.textContent = "Enviando…";
          adminApi("/api/admin/lembretes/" + encodeURIComponent(b.getAttribute("data-enviar-lembrete")) + "/enviar", { method: "POST", body: {} })
            .then(function () { CS.toast("Lembrete enviado!"); carregarLembretes(); })
            .catch(function (e) { b.disabled = false; b.textContent = "Enviar agora"; CS.toast(e.message, "erro"); });
        });
      });
    }).catch(function (e) {
      el.innerHTML = CS.erroHTML(e.message, true);
      CS.ligarRetry(el, carregarLembretes);
    });
  }

  /* ---------- Avaliações ---------- */
  function carregarAvaliacoes() {
    var el = CS.$("#avaliacoes-lista");
    el.innerHTML = CS.carregandoHTML("Carregando avaliações…");
    adminApi("/api/admin/avaliacoes").then(function (raw) {
      var lista = CS.asArray(raw && (raw.avaliacoes || raw));
      lista.sort(function (a, b) { return String(b.criado_em).localeCompare(String(a.criado_em)); });
      var media = lista.length ? (lista.reduce(function (acc, a) { return acc + CS.num(a.nota); }, 0) / lista.length) : 0;
      var baixas = lista.filter(function (a) { return CS.num(a.nota) <= 3; }).length;
      CS.$("#avaliacoes-resumo").innerHTML = '<div class="resumo-numeros">' +
        '<div class="numero-card"><strong>' + (lista.length ? media.toFixed(1).replace(".", ",") : "—") + "</strong><span>nota média</span></div>" +
        '<div class="numero-card"><strong>' + lista.length + "</strong><span>avaliações</span></div>" +
        '<div class="numero-card"><strong>' + baixas + "</strong><span>precisam de atenção</span></div></div>";

      if (!lista.length) {
        el.innerHTML = '<div class="vazio">Nenhuma avaliação ainda. Elas chegam depois de cada atendimento concluído.</div>';
        return;
      }
      el.innerHTML = '<div class="lista-itens">' + lista.map(function (av) {
        var nota = CS.num(av.nota);
        var baixa = nota <= 3;
        var tel = av.cliente_telefone || (av.cliente && av.cliente.telefone) || "";
        return '<article class="item-linha' + (baixa ? " destaque-erro" : "") + '"><div class="item-linha__corpo">' +
          '<p style="font-size:1.4rem;color:#e79a1e;letter-spacing:2px">' + "★".repeat(nota) + '<span style="color:#cbb3a4">' + "★".repeat(5 - nota) + "</span></p>" +
          "<h3>" + CS.esc(av.cliente_nome || (av.cliente && av.cliente.nome) || "Cliente") + "</h3>" +
          '<p class="texto-suave">' + CS.esc(av.servico_nome || "") + (av.criado_em ? " · " + CS.esc(CS.fmtData(av.criado_em)) : "") + "</p>" +
          (av.comentario ? "<p>" + CS.esc(av.comentario) + "</p>" : "") +
          (baixa ? '<span class="etiqueta etiqueta--erro">Precisa de atenção</span>' : "") +
          '</div><div class="item-linha__acoes">' +
          (baixa && tel ? '<a class="btn btn--pequeno" href="https://wa.me/' + CS.telDigitos(tel) + '" target="_blank" rel="noopener">Falar com a cliente</a>' : "") +
          "</div></article>";
      }).join("") + "</div>";
    }).catch(function (e) {
      el.innerHTML = CS.erroHTML(e.message, true);
      CS.ligarRetry(el, carregarAvaliacoes);
    });
  }

  /* ---------- Configurações ---------- */
  function achatarConfig(raw) {
    var plano = {};
    estado.configBruta = raw;
    if (Array.isArray(raw)) {
      estado.configForma = "lista";
      raw.forEach(function (item) {
        if (item && item.chave != null) plano[item.chave] = item.valor;
      });
      return plano;
    }
    estado.configForma = "mapa";
    var fonte = (raw && (raw.configuracoes || raw.config || raw)) || {};
    Object.keys(fonte).forEach(function (k) {
      var v = fonte[k];
      if (v && typeof v === "object" && !Array.isArray(v)) {
        Object.keys(v).forEach(function (k2) { plano[k2] = v[k2]; });
        plano[k] = v;
      } else {
        plano[k] = v;
      }
    });
    return plano;
  }

  function cfgVal(plano, chaves, padrao) {
    for (var i = 0; i < chaves.length; i++) {
      if (plano[chaves[i]] != null && plano[chaves[i]] !== "") return plano[chaves[i]];
    }
    return padrao;
  }

  function carregarConfig() {
    var el = CS.$("#config-form");
    el.innerHTML = CS.carregandoHTML("Carregando configurações…");
    adminApi("/api/admin/configuracoes").then(function (raw) {
      var plano = achatarConfig(raw);
      var segSexIni = cfgVal(plano, ["seg_sex_inicio", "expediente_seg_sex_inicio", "semana_inicio"], "09:00");
      var segSexFim = cfgVal(plano, ["seg_sex_fim", "expediente_seg_sex_fim", "semana_fim"], "19:00");
      var sabIni = cfgVal(plano, ["sab_inicio", "expediente_sab_inicio", "sabado_inicio"], "09:00");
      var sabFim = cfgVal(plano, ["sab_fim", "expediente_sab_fim", "sabado_fim"], "16:00");
      var slot = cfgVal(plano, ["slot_min", "slot", "intervalo_min"], 30);
      var antecedencia = cfgVal(plano, ["antecedencia_min", "antecedencia_minima_min"], 60);
      var horizonte = cfgVal(plano, ["horizonte_dias"], 30);
      var avValor = cfgVal(plano, ["avaliacao_valor"], 40);
      var avDur = cfgVal(plano, ["avaliacao_duracao_min", "avaliacao_min"], 15);
      var politica = cfgVal(plano, ["politica_cancelamento", "cancelamento"], "");
      var modoPag = cfgVal(plano, ["payments_mode", "modo_pagamento"], "simulado");
      var modoWhats = cfgVal(plano, ["whatsapp_mode", "modo_whatsapp"], "desligado");

      el.innerHTML =
        "<h3>Expediente</h3>" +
        '<div class="linha-campos linha-campos--2">' +
        '<div class="campo"><label for="cfg-segsex-ini">Segunda a sexta — abre</label><input type="time" id="cfg-segsex-ini" value="' + CS.esc(segSexIni) + '"></div>' +
        '<div class="campo"><label for="cfg-segsex-fim">Segunda a sexta — fecha</label><input type="time" id="cfg-segsex-fim" value="' + CS.esc(segSexFim) + '"></div>' +
        '<div class="campo"><label for="cfg-sab-ini">Sábado — abre</label><input type="time" id="cfg-sab-ini" value="' + CS.esc(sabIni) + '"></div>' +
        '<div class="campo"><label for="cfg-sab-fim">Sábado — fecha</label><input type="time" id="cfg-sab-fim" value="' + CS.esc(sabFim) + '"></div></div>' +
        '<p class="texto-suave">Domingo: fechado.</p>' +
        '<div class="linha-campos linha-campos--3">' +
        '<div class="campo"><label for="cfg-slot">Intervalo dos horários (min)</label><input type="number" id="cfg-slot" min="5" step="5" value="' + CS.esc(slot) + '"></div>' +
        '<div class="campo"><label for="cfg-antecedencia">Antecedência mínima (min)</label><input type="number" id="cfg-antecedencia" min="0" step="15" value="' + CS.esc(antecedencia) + '"></div>' +
        '<div class="campo"><label for="cfg-horizonte">Agendar até (dias)</label><input type="number" id="cfg-horizonte" min="1" step="1" value="' + CS.esc(horizonte) + '"></div></div>' +
        "<h3 class='mt-3'>Avaliação</h3>" +
        '<div class="linha-campos linha-campos--2">' +
        '<div class="campo"><label for="cfg-av-valor">Valor da avaliação (R$)</label><input type="number" id="cfg-av-valor" min="0" step="0.01" value="' + CS.esc(avValor) + '"></div>' +
        '<div class="campo"><label for="cfg-av-dur">Duração da avaliação (min)</label><input type="number" id="cfg-av-dur" min="5" step="5" value="' + CS.esc(avDur) + '"></div></div>' +
        "<h3 class='mt-3'>Política de cancelamento</h3>" +
        '<div class="campo"><label for="cfg-politica">Texto mostrado para as clientes</label>' +
        '<textarea id="cfg-politica" placeholder="Ex.: Cancelamentos e remarcações com pelo menos 24h de antecedência. O sinal é abatido em remarcações feitas dentro do prazo.">' + CS.esc(politica) + "</textarea></div>" +
        '<button type="button" class="btn" id="btn-salvar-config">Salvar configurações</button>' +
        "<h3 class='mt-3'>Modos do sistema (somente leitura)</h3>" +
        '<p>Pagamentos: <span class="etiqueta ' + (modoPag === "simulado" ? "etiqueta--aviso" : "etiqueta--ok") + '">' + CS.esc(modoPag) + "</span> " +
        'WhatsApp: <span class="etiqueta ' + (modoWhats === "producao" ? "etiqueta--ok" : "etiqueta--aviso") + '">' + CS.esc(modoWhats) + "</span></p>" +
        '<p class="alerta alerta--info">Os modos de pagamento e WhatsApp são alterados no servidor por segurança (ambiente de teste × produção). ' +
        (modoPag === "simulado" ? "Hoje os Pix são <strong>simulados</strong> — nenhum valor real é cobrado." : "") +
        (modoWhats !== "producao" ? " As mensagens de WhatsApp estão em modo de teste/desligado e são apenas registradas." : "") + "</p>";

      CS.$("#btn-salvar-config").addEventListener("click", function () {
        var btn = this;
        var novos = {
          seg_sex_inicio: CS.$("#cfg-segsex-ini").value,
          seg_sex_fim: CS.$("#cfg-segsex-fim").value,
          sab_inicio: CS.$("#cfg-sab-ini").value,
          sab_fim: CS.$("#cfg-sab-fim").value,
          slot_min: Number(CS.$("#cfg-slot").value) || 30,
          antecedencia_min: Number(CS.$("#cfg-antecedencia").value) || 60,
          horizonte_dias: Number(CS.$("#cfg-horizonte").value) || 30,
          avaliacao_valor: Number(CS.$("#cfg-av-valor").value) || 40,
          avaliacao_duracao_min: Number(CS.$("#cfg-av-dur").value) || 15,
          politica_cancelamento: CS.$("#cfg-politica").value.trim()
        };
        var corpo = estado.configForma === "lista"
          ? Object.keys(novos).map(function (k) { return { chave: k, valor: novos[k] }; })
          : novos;
        btn.disabled = true;
        btn.textContent = "Salvando…";
        adminApi("/api/admin/configuracoes", { method: "PUT", body: corpo })
          .then(function () {
            btn.disabled = false;
            btn.textContent = "Salvar configurações";
            CS.toast("Configurações salvas!");
          })
          .catch(function (e) {
            btn.disabled = false;
            btn.textContent = "Salvar configurações";
            CS.$("#config-erro").innerHTML = CS.erroHTML(e.message, false);
          });
      });
    }).catch(function (e) {
      el.innerHTML = CS.erroHTML(e.message, true);
      CS.ligarRetry(el, carregarConfig);
    });
  }

  CS.$("#btn-cfg-senha").addEventListener("click", function () {
    var nova = CS.$("#cfg-nova-senha").value;
    var erroEl = CS.$("#senha-erro");
    if (nova.length < 8) { erroEl.innerHTML = CS.erroHTML("A nova senha precisa ter pelo menos 8 caracteres.", false); return; }
    if (nova !== CS.$("#cfg-confirma-senha").value) { erroEl.innerHTML = CS.erroHTML("As senhas não conferem.", false); return; }
    erroEl.innerHTML = "";
    var btn = this;
    btn.disabled = true;
    adminApi("/api/admin/senha", { method: "POST", body: { senha_atual: CS.$("#cfg-senha-atual").value, nova_senha: nova } })
      .then(function () {
        btn.disabled = false;
        CS.$("#cfg-senha-atual").value = "";
        CS.$("#cfg-nova-senha").value = "";
        CS.$("#cfg-confirma-senha").value = "";
        CS.toast("Senha trocada com sucesso!");
      })
      .catch(function (e) {
        btn.disabled = false;
        erroEl.innerHTML = CS.erroHTML(e.message, false);
      });
  });

  CS.$("#btn-sair").addEventListener("click", function () {
    CS.api("/api/admin/sair", { method: "POST", body: {} }).catch(function () { return null; })
      .then(function () { window.location.href = "/entrar"; });
  });

  /* ---------- WhatsApp (configurador com QR code) ---------- */
  var waPolling = null;
  var waQrGeradoEm = 0;
  var waConectando = false;

  function pararPollingWhatsApp() {
    if (waPolling) { clearInterval(waPolling); waPolling = null; }
  }

  function waErro(mensagem) {
    CS.$("#wa-erro").innerHTML = mensagem ? CS.erroHTML(mensagem, false) : "";
  }

  var WA_EVENTO_ROTULOS = {
    whatsapp_qr_gerado: "QR code gerado",
    whatsapp_conectado: "WhatsApp conectado",
    whatsapp_desconectado: "WhatsApp desconectado",
    whatsapp_modo_alterado: "Modo de envio alterado",
    whatsapp_webhook_configurado: "Webhook configurado",
    whatsapp_producao_aprovado: "Aval de produção alterado",
    whatsapp_numero_oficial: "Número oficial definido",
    whatsapp_simulado: "Mensagem simulada (teste)",
    whatsapp_falhou: "Falha de envio"
  };

  function renderWhatsApp(st) {
    var pontoClasse = st.estado === "open" ? "wa-ponto--open"
      : st.estado === "connecting" ? "wa-ponto--connecting"
      : st.estado === "close" ? "wa-ponto--close" : "";
    var detalhes = [];
    if (st.estado === "open" && st.numero_conectado_formatado) {
      detalhes.push("Número conectado: <strong>" + CS.esc(st.numero_conectado_formatado) + "</strong>");
    }
    if (st.instancia) detalhes.push("Instância: " + CS.esc(st.instancia));
    detalhes.push("Webhook: " + (st.webhook && st.webhook.configurado
      ? "configurado (" + CS.esc(st.webhook.url || "") + ")"
      : "ainda não configurado — ele é ajustado ao conectar"));
    if (st.faltando && st.faltando.length) {
      detalhes.push("Falta no servidor: " + CS.esc(st.faltando.join(", ")));
    }
    CS.$("#wa-status").innerHTML =
      '<p class="wa-status-linha"><span class="wa-ponto ' + pontoClasse + '" aria-hidden="true"></span>' +
      CS.esc(st.estado_rotulo || st.estado || "—") +
      ' <span class="etiqueta ' + (st.modo === "producao" ? "etiqueta--ok" : "etiqueta--aviso") + '">Modo ' + CS.esc(st.modo_rotulo || st.modo) + "</span></p>" +
      '<ul class="wa-detalhes">' + detalhes.map(function (d) { return "<li>" + d + "</li>"; }).join("") + "</ul>" +
      (st.instrucao ? '<p class="texto-suave mt-1">' + CS.esc(st.instrucao) + "</p>" : "");

    CS.$("#wa-simulado").innerHTML = st.simulado
      ? '<p class="wa-simulado"><strong>Modo simulado (demonstração):</strong> a Evolution real ainda não está ligada neste servidor. O QR é de teste, a conexão é simulada e nenhuma mensagem real é enviada.</p>'
      : "";

    CS.$("#wa-modo-atual").innerHTML = "Modo atual: <strong>" + CS.esc(st.modo_rotulo || st.modo) + "</strong>" +
      (st.modo === "producao" ? " — mensagens reais ligadas." : " — nenhuma mensagem real é enviada.");
    CS.$("#wa-trava-estado").innerHTML =
      (st.producao_aprovado ? "✅ Aval de Antonio: <strong>ligado</strong>" : "⬜ Aval de Antonio: <strong>desligado</strong>") + "<br>" +
      (st.numero_oficial_formatado ? "✅ Número oficial: <strong>" + CS.esc(st.numero_oficial_formatado) + "</strong>" : "⬜ Número oficial: <strong>não confirmado</strong>") + "<br>" +
      (st.pode_producao ? "A trava está completa: já é possível ligar o modo Produção." : "Com a trava incompleta, o modo Produção é recusado e o WhatsApp fica em Teste.");

    var campoNumero = CS.$("#wa-numero-oficial");
    if (document.activeElement !== campoNumero && st.numero_oficial_formatado) {
      campoNumero.value = st.numero_oficial_formatado;
    }
    if (document.activeElement !== CS.$("#wa-aprovado")) {
      CS.$("#wa-aprovado").checked = !!st.producao_aprovado;
    }

    if (st.estado === "open") {
      CS.$("#wa-qr").innerHTML = '<p class="wa-qr-vazio">✅ WhatsApp conectado' +
        (st.numero_conectado_formatado ? " no número <strong>" + CS.esc(st.numero_conectado_formatado) + "</strong>" : "") +
        ". Não é preciso ler QR code.</p>";
      waConectando = false;
    } else if (st.qr && st.qr.imagem) {
      mostrarQrWhatsApp(st.qr);
    }

    var eventos = CS.asArray(st.eventos);
    CS.$("#wa-eventos").innerHTML = eventos.length
      ? '<ul class="wa-eventos">' + eventos.map(function (ev) {
          var rotulo = WA_EVENTO_ROTULOS[ev.tipo] || ev.tipo;
          var extra = "";
          if (ev.dados && ev.dados.para) extra = " → " + ev.dados.para;
          if (ev.dados && ev.dados.simulado) extra += " (simulado)";
          return "<li><strong>" + CS.esc(rotulo) + "</strong>" + CS.esc(extra) +
            '<span class="wa-evento-quando">' + CS.esc(CS.fmtDataHora(ev.criado_em)) + "</span></li>";
        }).join("") + "</ul>"
      : '<p class="texto-suave">Nenhum evento de conexão ainda. Toque em “Conectar com QR code” para começar.</p>';
  }

  function mostrarQrWhatsApp(qr) {
    if (!qr || !qr.imagem) return;
    CS.$("#wa-qr").innerHTML = '<img src="' + CS.esc(qr.imagem) + '" alt="QR code para conectar o WhatsApp da Carol">' +
      (qr.codigo_pareamento ? '<p>Código de pareamento: <strong>' + CS.esc(qr.codigo_pareamento) + "</strong></p>" : "") +
      '<p class="texto-suave">Aguardando a leitura… esta tela confere a conexão a cada 3 segundos.</p>';
  }

  function carregarWhatsApp() {
    waErro("");
    adminApi("/api/admin/whatsapp/status").then(function (st) {
      renderWhatsApp(st);
      // QR expirado (mais de 25 s aguardando): gera um novo automaticamente.
      if (waConectando && st.estado === "connecting" && Date.now() - waQrGeradoEm > 25000) {
        conectarWhatsApp(true);
        return;
      }
      if (waConectando && st.estado === "open") {
        waConectando = false;
        CS.toast("WhatsApp conectado! 🎉");
      }
    }).catch(function (e) {
      waErro(e.message);
    });
    if (!waPolling) {
      waPolling = setInterval(function () {
        if (estado.aba === "whatsapp") carregarWhatsApp();
      }, 3000);
    }
  }

  function conectarWhatsApp(renovacao) {
    var btn = CS.$("#wa-btn-conectar");
    if (!renovacao) { btn.disabled = true; btn.textContent = "Gerando QR code…"; }
    waErro("");
    adminApi("/api/admin/whatsapp/conectar", { method: "POST", body: {} }).then(function (r) {
      btn.disabled = false;
      btn.textContent = "Conectar com QR code";
      waConectando = true;
      waQrGeradoEm = Date.now();
      if (r.qr) mostrarQrWhatsApp(r.qr);
      if (!renovacao) CS.toast(r.mensagem || "QR code gerado. Aponte o celular da Carol para o código.");
      carregarWhatsApp();
    }).catch(function (e) {
      btn.disabled = false;
      btn.textContent = "Conectar com QR code";
      waConectando = false;
      waErro(e.message);
    });
  }

  CS.$("#wa-btn-conectar").addEventListener("click", function () { conectarWhatsApp(false); });

  CS.$("#wa-btn-desconectar").addEventListener("click", function () {
    var btn = this;
    if (!btn.getAttribute("data-confirmando")) {
      btn.setAttribute("data-confirmando", "1");
      btn.textContent = "Confirmar desconexão?";
      setTimeout(function () { if (btn.isConnected) { btn.removeAttribute("data-confirmando"); btn.textContent = "Desconectar"; } }, 5000);
      return;
    }
    btn.removeAttribute("data-confirmando");
    btn.disabled = true;
    btn.textContent = "Desconectando…";
    waErro("");
    adminApi("/api/admin/whatsapp/desconectar", { method: "POST", body: {} }).then(function () {
      btn.disabled = false;
      btn.textContent = "Desconectar";
      waConectando = false;
      CS.$("#wa-qr").innerHTML = '<p class="wa-qr-vazio">WhatsApp desconectado. Toque em “Conectar com QR code” para conectar de novo.</p>';
      CS.toast("WhatsApp desconectado.");
      carregarWhatsApp();
    }).catch(function (e) {
      btn.disabled = false;
      btn.textContent = "Desconectar";
      waErro(e.message);
    });
  });

  function alterarModoWhatsApp(modo) {
    waErro("");
    adminApi("/api/admin/whatsapp/modo", { method: "POST", body: { modo: modo } }).then(function (r) {
      CS.toast(r.mensagem || "Modo alterado.");
      carregarWhatsApp();
    }).catch(function (e) {
      waErro(e.message);
    });
  }
  CS.$("#wa-btn-modo-teste").addEventListener("click", function () { alterarModoWhatsApp("teste"); });
  CS.$("#wa-btn-modo-producao").addEventListener("click", function () { alterarModoWhatsApp("producao"); });

  CS.$("#wa-btn-numero").addEventListener("click", function () {
    var btn = this;
    btn.disabled = true;
    waErro("");
    adminApi("/api/admin/whatsapp/numero-oficial", { method: "POST", body: { numero: CS.$("#wa-numero-oficial").value } }).then(function (r) {
      btn.disabled = false;
      CS.toast("Número oficial salvo: " + (r.numero_oficial_formatado || ""));
      carregarWhatsApp();
    }).catch(function (e) {
      btn.disabled = false;
      waErro(e.message);
    });
  });

  CS.$("#wa-btn-aprovado").addEventListener("click", function () {
    var btn = this;
    btn.disabled = true;
    waErro("");
    adminApi("/api/admin/whatsapp/producao-aprovado", {
      method: "POST",
      body: { aprovado: CS.$("#wa-aprovado").checked, confirmacao: CS.$("#wa-confirmacao").value }
    }).then(function (r) {
      btn.disabled = false;
      CS.$("#wa-confirmacao").value = "";
      CS.toast(r.mensagem || "Aval salvo.");
      carregarWhatsApp();
    }).catch(function (e) {
      btn.disabled = false;
      waErro(e.message);
    });
  });

  /* ---------- Início ---------- */
  estado.grade = gradePadrao();
  renderGrade();
  CS.$("#sv-ajustes-lista").innerHTML = linhaAjusteHTML();
  ligarRemoverAjustes(CS.$("#sv-ajustes-lista"));
  trocarAba("hoje");
})();
