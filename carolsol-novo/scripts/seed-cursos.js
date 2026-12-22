// Seed da Invisible Academy + Projeto Elo (Etapa 3). Idempotente por slug.
//
// Fontes (leitura apenas do projeto antigo, invisible-site.ts):
// - 5 cursos reais: Métodos Clássicos (Iniciante), Fita Invisible
//   (Intermediário), Micro Link (Avançado), Colorimetria para Mega Hair
//   (Intermediário), Gestão e Marketing para Mega Hair (Todos os níveis).
// - Métodos Clássicos: preço/carga REAIS da página atual (R$ 297,00, 30h,
//   24 aulas).
// - CONFERIR COM A CAROL: preços/cargas dos cursos 2–5 não são públicos
//   hoje. Valores sugeridos e EDITÁVEIS no painel: Fita Invisible
//   R$ 397/20h, Micro Link R$ 497/24h, Colorimetria R$ 247/12h,
//   Gestão e Marketing R$ 197/10h.
// - Vídeos: placeholders declarados (aulas de vídeo sem URL exibem
//   "vídeo a gravar/subir pela Carol"); a Carol cola os links reais
//   (YouTube/Vimeo/MP4) no painel. Conteúdo em texto já vem inicial.
// - Grade já cadastrada não é sobrescrita em re-seed (preserva progresso
//   das alunas); só os dados do curso e o vínculo do kit são atualizados.
// - Kit: produto "Kit de materiais — Métodos Clássicos" na loja
//   (preço editável, CONFERIR COM A CAROL) vinculado ao curso 1.
// - Elo: números de transparência públicos atuais (850+ perucas,
//   1200+ mulheres, 45 parceiros) semeados no schema; fotos/histórias
//   reais do Elo aguardam envio da Carol (página usa textos curtos).
import { fileURLToPath } from 'node:url';
import { transacao, fecharPool } from '../server/db.js';

const VIDEO_PLACEHOLDER = null; // Carol sobe o vídeo real pelo painel

function textoAula(objetivo, passos, cuidados, treino) {
  return [
    `Objetivo da aula: ${objetivo}`,
    '',
    'Passo a passo:',
    ...passos.map((p, i) => `${i + 1}. ${p}`),
    '',
    `Cuidados importantes: ${cuidados}`,
    '',
    `Para treinar: ${treino}`,
  ].join('\n');
}

export const CURSOS_SEED = [
  {
    slug: 'mega-hair-metodos-classicos',
    titulo: 'Mega Hair — Métodos Clássicos',
    subtitulo: 'As técnicas mais utilizadas no mercado, do zero ao atendimento completo',
    descricao: 'Formação completa para quem está começando no mega hair: avaliação, fita adesiva, ponto americano, entrelace, microcápsula, manutenção, colorimetria básica e precificação. Aulas práticas passo a passo com a Carol Sol, certificado ao concluir e acesso pelo seu WhatsApp, sem senha longa.',
    nivel: 'Iniciante', preco: 297, carga_horas: 30, ordem: 1,
    foto_url: '/assets/fotos/curso-metodos-classicos.svg',
    kit: true,
    modulos: [
      {
        titulo: 'Módulo 1 — Fundamentos e avaliação',
        aulas: [
          { titulo: 'Boas-vindas e mapa da profissão', tipo: 'video', duracao_min: 20, preview: true,
            descricao: 'Como o mercado de mega hair funciona e o que você vai dominar neste curso.',
            conteudo: textoAula('entender o mercado, os métodos e a jornada da aluna até o primeiro atendimento pago.',
              ['Conheça os métodos que você vai aprender e para qual cliente cada um serve.', 'Monte seu kit inicial de trabalho com o essencial, sem gastar à toa.', 'Organize seu espaço de atendimento com higiene e apresentação profissional.'],
              'Não prometa resultado sem avaliação: cada cabelo pede uma técnica e uma quantidade.',
              'Liste 5 salões da sua região e anote quais métodos eles oferecem e a faixa de preço.') },
          { titulo: 'Anatomia do fio e saúde capilar', tipo: 'texto', duracao_min: 45,
            descricao: 'Estrutura do fio, elasticidade, porosidade e sinais de alerta.',
            conteudo: textoAula('reconhecer fios saudáveis, fragilizados e os casos em que o mega hair deve esperar.',
              ['Teste de elasticidade e porosidade com mecha de prova.', 'Identifique quebra, corte químico e couro cabeludo sensibilizado.', 'Registre tudo na ficha da cliente antes de qualquer aplicação.'],
              'Cabelo elástico ou emborrachado não recebe mega: primeiro tratamento, depois alongamento.',
              'Faça o teste de mecha em 3 cabelos diferentes e anote o resultado de cada um.') },
          { titulo: 'Avaliação completa da cliente', tipo: 'video', duracao_min: 50,
            descricao: 'Anamnese, escolha da técnica, comprimento e quantidade de gramas.',
            conteudo: textoAula('conduzir a avaliação que define técnica, gramas, preço e prazo com segurança.',
              ['Pergunte histórico químico, rotina de cuidados e expectativa da cliente.', 'Meça comprimento atual e defina o comprimento final desejado.', 'Calcule as gramas pelo volume natural e pelo efeito buscado.', 'Apresente preço, tempo de aplicação e manutenção por escrito.'],
              'Avaliação paga e abatida do serviço filtra curiosos e valoriza seu tempo.',
              'Simule 3 avaliações completas com fichas preenchidas de ponta a ponta.') },
          { titulo: 'Higiene, biossegurança e organização', tipo: 'texto', duracao_min: 35,
            descricao: 'Esterilização, descarte e padrão de atendimento profissional.',
            conteudo: textoAula('montar a rotina de higiene que protege cliente e profissional.',
              ['Separe ferramentas por cliente e higienize entre atendimentos.', 'Descarte agulhas e lâminas em coletor próprio.', 'Mantenha bancada limpa e materiais identificados.'],
              'Nunca reutilize material descartável, mesmo com a mesma cliente.',
              'Monte seu checklist de abertura e fechamento do atendimento.') },
          { titulo: 'Tipos de cabelo e fibras: como escolher o material', tipo: 'video', duracao_min: 55,
            descricao: 'Cabelo humano, fibra russa e sintéticos: diferenças, custos e indicações.',
            conteudo: textoAula('escolher o material certo para cada técnica, orçamento e durabilidade.',
              ['Compare brilho, movimento e resistência ao calor de cada material.', 'Confira origem e qualidade: mecha de prova com água e calor.', 'Precifique o material com margem, sem embutir prejuízo.'],
              'Material barato que embaraça na primeira lavagem destrói sua reputação.',
              'Monte uma tabela comparativa de 3 fornecedores com custo por grama.') },
          { titulo: 'Preparação do cabelo natural', tipo: 'texto', duracao_min: 40,
            descricao: 'Lavagem, secagem, divisão e proteção do fio antes da aplicação.',
            conteudo: textoAula('preparar a base para qualquer método com divisão limpa e fio protegido.',
              ['Lave com shampoo de limpeza profunda e seque 100%.', 'Divida em seções com clipes, respeitando o desenho da cabeça.', 'Proteja a raiz e deixe a margem de segurança nas bordas.'],
              'Cabelo úmido ou com resíduo de óleo solta fita, cola e cápsula.',
              'Treine a divisão em cabeça de treino até ficar simétrica dos dois lados.') },
        ],
      },
      {
        titulo: 'Módulo 2 — Fita adesiva e ponto americano',
        aulas: [
          { titulo: 'Fita adesiva: fundamentos e materiais', tipo: 'video', duracao_min: 45,
            descricao: 'Quando indicar, contraindicações e o kit completo da técnica.',
            conteudo: textoAula('dominar a lógica da fita: sanduíche de mechas, posicionamento e durabilidade.',
              ['Confira o kit: fitas, removedor, alicate de pressão e pente fino.', 'Posicione as faixas respeitando o caimento natural.', 'Pressione com alicate para selar sem esmagar o fio.'],
              'Fita em cabelo muito fino ou oleoso pede avaliação redobrada e manutenção mais curta.',
              'Aplique 2 faixas em cabeça de treino e confira o acabamento por baixo e por cima.') },
          { titulo: 'Fita adesiva: aplicação completa passo a passo', tipo: 'video', duracao_min: 90,
            descricao: 'Aplicação de cabeça toda com acabamento invisível.',
            conteudo: textoAula('executar a aplicação completa com distribuição equilibrada de volume.',
              ['Divida em linhas horizontais da nuca ao topo.', 'Alterne faixas deixando respiro entre elas.', 'Finalize com corte de integração e escova de acabamento.'],
              'Nunca cole fita sobre fita nem na linha da testa: aparece e machuca.',
              'Cronometre sua aplicação completa e anote onde você perde tempo.') },
          { titulo: 'Fita adesiva: remoção e manutenção', tipo: 'texto', duracao_min: 50,
            descricao: 'Remoção sem dano, reaplicação e troca de fitas.',
            conteudo: textoAula('remover e reaplicar preservando o fio natural e o material.',
              ['Aplique removedor e aguarde o tempo de ação.', 'Deslize a faixa sem puxar; limpe o resíduo com calma.', 'Troque as fitas, lave o material e reaplique.'],
              'Forçar a remoção arranca fio natural e gera reclamação.',
              'Treine a remoção completa medindo o tempo e o resíduo restante.') },
          { titulo: 'Ponto americano: fundamentos e costura invisível', tipo: 'video', duracao_min: 60,
            descricao: 'Trança base, telas e costura com acabamento imperceptível.',
            conteudo: textoAula('construir a base trançada e costurar telas com tensão equilibrada.',
              ['Trance a base firme sem apertar o couro cabeludo.', 'Costure a tela acompanhando a trança, ponto a ponto.', 'Confira por baixo: nenhum fio solto, nenhuma ponta aparecendo.'],
              'Base apertada demais causa dor e tração; folgada demais solta a tela.',
              'Costure 1 tela completa em treino e avalie o verso com espelho.') },
          { titulo: 'Ponto americano: aplicação e manutenção', tipo: 'texto', duracao_min: 60,
            descricao: 'Cabeça toda, preenchimento e prazos de retorno.',
            conteudo: textoAula('aplicar e manter o ponto americano com retorno programado.',
              ['Distribua as telas pelo volume desejado.', 'Agende a manutenção entre 45 e 60 dias.', 'Oriente a cliente sobre lavagem e escovação na base.'],
              'Passar do prazo de manutenção emaranha a base e danifica o fio.',
              'Monte seu roteiro de orientação pós-aplicação para entregar à cliente.') },
          { titulo: 'Acabamento, corte de integração e finalização', tipo: 'video', duracao_min: 55,
            descricao: 'O corte que faz o mega parecer cabelo natural.',
            conteudo: textoAula('integrar comprimento e volume com corte e finalização profissionais.',
              ['Desfie as pontas do material para tirar o efeito “cortina”.', 'Ajuste camadas acompanhando o rosto da cliente.', 'Finalize com escova ou ondas e confira em movimento.'],
              'Mega sem corte de integração denuncia o alongamento de longe.',
              'Fotografe antes e depois do acabamento em 3 treinos e compare.') },
        ],
      },
      {
        titulo: 'Módulo 3 — Entrelace e microcápsula',
        aulas: [
          { titulo: 'Entrelace: trança base e fechamento', tipo: 'video', duracao_min: 70,
            descricao: 'Base completa, fechamento invisível e indicações.',
            conteudo: textoAula('executar o entrelace com base segura e fechamento natural.',
              ['Trance a base em desenho que distribua a tensão.', 'Costure as telas em espiral até o fechamento.', 'Feche com acabamento que imita a raiz natural.'],
              'Entrelace pede pausa entre aplicações para o fio natural respirar.',
              'Desenhe 2 mapas de trança base e execute um deles em treino.') },
          { titulo: 'Entrelace: manutenção e cuidados', tipo: 'texto', duracao_min: 45,
            descricao: 'Higienização da base, prazos e retirada segura.',
            conteudo: textoAula('manter e retirar o entrelace sem comprometer o cabelo natural.',
              ['Oriente a higienização do couro cabeludo entre as telas.', 'Respeite o prazo máximo de uso contínuo.', 'Retire desfazendo a costura com tesoura de ponta fina, sem pressa.'],
              'Umidade presa na base gera odor e fragiliza o fio.',
              'Escreva o guia de cuidados do entrelace em linguagem simples para a cliente.') },
          { titulo: 'Microcápsula de queratina: fundamentos', tipo: 'video', duracao_min: 60,
            descricao: 'Cápsulas, pinça térmica, distância da raiz e durabilidade.',
            conteudo: textoAula('entender a microcápsula: fusão, tamanho da mecha e ponto de aplicação.',
              ['Separe mechas finas e proporcionais à cápsula.', 'Mantenha a distância segura da raiz.', 'Funda com a pinça térmica sem encostar no couro cabeludo.'],
              'Cápsula grande demais pesa e quebra o fio de sustentação.',
              'Aplique 20 cápsulas em treino e confira tamanho e distância de todas.') },
          { titulo: 'Microcápsula: aplicação completa', tipo: 'video', duracao_min: 120,
            descricao: 'Cabeça toda com distribuição, tempo e organização do atendimento longo.',
            conteudo: textoAula('conduzir a aplicação longa com ritmo, pausas e qualidade constante.',
              ['Divida por quadrantes e avance linha a linha.', 'Confira a cada quadrante: distância, tamanho e caimento.', 'Finalize com corte de integração e orientações de manutenção.'],
              'Atendimento de até 10h pede sinal de reserva e pausas programadas.',
              'Monte o roteiro do dia de microcápsula: horários, pausas e materiais por etapa.') },
          { titulo: 'Microcápsula: remoção, reaplicação e preenchimento', tipo: 'texto', duracao_min: 60,
            descricao: 'Removedor, alicate, reaproveitamento e manutenção por preenchimento.',
            conteudo: textoAula('remover sem dano e manter o volume com preenchimentos.',
              ['Aplique o removedor e quebre a cápsula com o alicate próprio.', 'Deslize a mecha sem puxar o fio natural.', 'Reaplique cápsulas novas e complete o preenchimento onde caiu.'],
              'Remoção apressada é a maior causa de quebra na microcápsula.',
              'Treine a remoção de 20 cápsulas cronometrando e conferindo o fio retirado.') },
          { titulo: 'Escolha da técnica por tipo de cliente', tipo: 'texto', duracao_min: 40,
            descricao: 'Guia de decisão: fio, rotina, orçamento e manutenção.',
            conteudo: textoAula('indicar a técnica certa combinando fio, estilo de vida e bolso da cliente.',
              ['Mapeie rotina: piscina, academia, escova diária.', 'Cruze durabilidade e custo de manutenção de cada método.', 'Apresente 2 opções com prós e contras e deixe a cliente decidir informada.'],
              'A técnica mais cara nem sempre é a melhor para aquela cliente.',
              'Monte sua tabela de indicação com 5 perfis de cliente e a técnica ideal.') },
        ],
      },
      {
        titulo: 'Módulo 4 — Colorimetria, atendimento e negócio',
        aulas: [
          { titulo: 'Colorimetria básica para mega hair', tipo: 'video', duracao_min: 60,
            descricao: 'Altura de tom, reflexo e harmonia entre natural e material.',
            conteudo: textoAula('casar a cor do material com o cabelo natural sem manchar nem desbotar.',
              ['Identifique altura de tom e reflexo predominante.', 'Faça mecha de prova antes de colorir o material.', 'Prefira escurecer ou matizar a descolorir fibra e cabelo tratado.'],
              'Descolorir material já processado pode derreter a fibra.',
              'Monte 5 combinações de cor natural × material e registre o resultado.') },
          { titulo: 'Matização e correção de cor do material', tipo: 'texto', duracao_min: 45,
            descricao: 'Neutralizar reflexos indesejados com segurança.',
            conteudo: textoAula('corrigir amarelado, esverdeado e manchas com matização controlada.',
              ['Diagnostique o reflexo indesejado na luz natural.', 'Aplique matizador com tempo controlado e mecha de prova.', 'Hidrate após qualquer processo químico no material.'],
              'Matizador em excesso escurece e mancha: menos é mais.',
              'Corrija 2 mechas de treino e fotografe antes e depois.') },
          { titulo: 'Atendimento que fideliza: do agendamento ao pós', tipo: 'texto', duracao_min: 40,
            descricao: 'Confirmação, ficha técnica, garantia e lembrete de retorno.',
            conteudo: textoAula('transformar atendimento em retorno garantido com processo simples.',
              ['Confirme o horário e o sinal antes do dia.', 'Preencha a ficha técnica com foto antes/depois autorizada.', 'Agende o retorno preventivo já na saída da cliente.'],
              'Cliente sem lembrete de retorno volta com o mega vencido e culpa a técnica.',
              'Escreva suas mensagens de confirmação, pós-atendimento e retorno.') },
          { titulo: 'Precificação sem prejuízo', tipo: 'video', duracao_min: 55,
            descricao: 'Custo do material, seu tempo, margem e preço final.',
            conteudo: textoAula('precificar aplicação e manutenção cobrindo custo, tempo e lucro.',
              ['Some material, produtos e descartáveis por atendimento.', 'Valorize sua hora: tempo de aplicação × seu valor/hora.', 'Adicione margem e confira o preço final contra o mercado.'],
              'Preço copiado do concorrente sem conta própria vira prejuízo silencioso.',
              'Precifique 3 serviços completos com a planilha da aula.') },
          { titulo: 'Divulgação: fotos, Instagram e indicações', tipo: 'texto', duracao_min: 40,
            descricao: 'Antes/depois que vende e agenda cheia sem anúncio caro.',
            conteudo: textoAula('mostrar seu trabalho com fotos honestas e constância.',
              ['Fotografe antes/depois com a mesma luz e ângulo.', 'Poste o processo, não só o resultado.', 'Peça indicação oferecendo benefício para as duas.'],
              'Foto com filtro pesado gera expectativa impossível e reclamação.',
              'Monte seu calendário de 7 posts com antes/depois e bastidores.') },
          { titulo: 'Prova final: atendimento completo simulado', tipo: 'video', duracao_min: 90,
            descricao: 'Do agendamento à finalização: sua formatura prática.',
            conteudo: textoAula('executar o atendimento completo com avaliação, aplicação, acabamento e ficha.',
              ['Conduza a avaliação e registre a ficha.', 'Aplique a técnica escolhida com cronômetro.', 'Finalize, fotografe e agende o retorno.'],
              'Avalie seu próprio atendimento com a lista de conferência da aula.',
              'Repita a simulação até concluir dentro do tempo-alvo sem pular etapas.') },
        ],
      },
    ],
  },
  {
    slug: 'mega-hair-fita-invisible',
    titulo: 'Mega Hair — Fita Invisible',
    subtitulo: 'Técnica exclusiva com acabamento imperceptível',
    descricao: 'Especialização na fita invisible: posicionamento estratégico, acabamento que some no cabelo, remoção limpa e manutenção que fideliza. Para quem já domina a fita clássica e quer cobrar pelo acabamento premium.',
    nivel: 'Intermediário', preco: 397, carga_horas: 20, ordem: 2,
    foto_url: '/assets/fotos/curso-fita-invisible.svg',
    modulos: [
      {
        titulo: 'Módulo 1 — O invisível de verdade',
        aulas: [
          { titulo: 'O que torna a fita invisible', tipo: 'video', duracao_min: 30, preview: true,
            descricao: 'Diferenças para a fita clássica e onde o acabamento aparece.',
            conteudo: textoAula('enxergar os pontos onde a fita denuncia e como eliminá-los.',
              ['Compare fita clássica × invisible em luz natural.', 'Mapeie as zonas críticas: topo, laterais e nuca.', 'Escolha fitas ultrafinas e tons próximos da raiz.'],
              'Invisible não é milagre: é posicionamento + material + acabamento.',
              'Fotografe 3 aplicações suas e marque onde a fita aparece.') },
          { titulo: 'Mapa de posicionamento por formato de cabeça', tipo: 'texto', duracao_min: 45,
            descricao: 'Desenhos de aplicação para cada formato e tipo de fio.',
            conteudo: textoAula('desenhar o mapa de faixas que some em qualquer ângulo.',
              ['Respeite o redemoinho e a direção natural do fio.', 'Alterne alturas para não criar degrau de volume.', 'Deixe margem maior nas bordas de cabelo fino.'],
              'Mapa copiado sem olhar a cabeça da cliente aparece no primeiro vento.',
              'Desenhe 3 mapas para formatos diferentes de cabeça.') },
          { titulo: 'Aplicação invisible passo a passo', tipo: 'video', duracao_min: 80,
            descricao: 'Sanduíche perfeito, pressão certa e conferência em movimento.',
            conteudo: textoAula('executar a aplicação com conferência em movimento a cada linha.',
              ['Aplique linha a linha conferindo com a cabeça em movimento.', 'Pressione sem esmagar e sem deixar bolha de ar.', 'Teste rabo de cavalo e repartido lateral antes de finalizar.'],
              'Se aparece no teste do rabo, aparece na rua: corrija na hora.',
              'Aplique e filme o teste de movimento em treino.') },
        ],
      },
      {
        titulo: 'Módulo 2 — Manutenção premium e venda',
        aulas: [
          { titulo: 'Remoção limpa e reaplicação', tipo: 'texto', duracao_min: 50,
            descricao: 'Sem resíduo, sem quebra, sem perder o material.',
            conteudo: textoAula('remover e reaplicar mantendo o padrão invisível.',
              ['Removedor com tempo de ação respeitado.', 'Limpeza completa do resíduo antes da nova fita.', 'Reaplique com o mesmo mapa, ajustando o crescimento.'],
              'Resíduo antigo sob fita nova solta em dias.',
              'Cronometre remoção + reaplicação completa.') },
          { titulo: 'Correções: fita aparecendo, soltando e escorregando', tipo: 'video', duracao_min: 45,
            descricao: 'Diagnóstico rápido dos problemas mais comuns.',
            conteudo: textoAula('diagnosticar e corrigir os 3 problemas clássicos da fita.',
              ['Fita aparecendo: reposicione e reduza a mecha.', 'Soltando: revise limpeza da base e pressão.', 'Escorregando: ajuste quantidade de fio no sanduíche.'],
              'Corrigir sem diagnosticar repete o problema na manutenção seguinte.',
              'Monte sua tabela sintoma → causa → correção.') },
          { titulo: 'Precificando o acabamento premium', tipo: 'texto', duracao_min: 35,
            descricao: 'Como cobrar mais pelo invisible sem perder cliente.',
            conteudo: textoAula('posicionar o invisible como serviço premium com prova visual.',
              ['Mostre o teste de movimento na avaliação.', 'Compare clássica × invisible com fotos reais.', 'Monte pacote aplicação + primeira manutenção.'],
              'Premium sem prova vira só preço alto.',
              'Escreva sua apresentação de 1 minuto do serviço invisible.') },
        ],
      },
    ],
  },
  {
    slug: 'mega-hair-micro-link',
    titulo: 'Mega Hair — Micro Link',
    subtitulo: 'Domine a técnica de micro link e conquiste mais resultados',
    descricao: 'Especialização em micro link: anéis, tensão, distribuição fio a fio, manutenção e remoção segura. Técnica avançada para quem quer atender clientes que buscam mobilidade total do cabelo.',
    nivel: 'Avançado', preco: 497, carga_horas: 24, ordem: 3,
    foto_url: '/assets/fotos/curso-micro-link.svg',
    modulos: [
      {
        titulo: 'Módulo 1 — Fundamentos do micro link',
        aulas: [
          { titulo: 'Micro link: como funciona e para quem serve', tipo: 'video', duracao_min: 35, preview: true,
            descricao: 'Anéis de silicone, mobilidade e perfil ideal de cliente.',
            conteudo: textoAula('entender a mecânica do anel e indicar a técnica com precisão.',
              ['Conheça tipos de anel e alicates de fechamento/abertura.', 'Avalie espessura do fio: micro link pede fio com sustentação.', 'Explique mobilidade e manutenção para a cliente decidir.'],
              'Fio muito fino ou fragilizado não sustenta anel: indique outra técnica.',
              'Monte sua ficha de indicação do micro link.') },
          { titulo: 'Tensão, distância e tamanho da mecha', tipo: 'texto', duracao_min: 50,
            descricao: 'O trio que decide conforto e durabilidade.',
            conteudo: textoAula('calibrar mecha, distância da raiz e pressão do anel.',
              ['Mecha proporcional ao anel: nem fina nem grossa demais.', 'Distância da raiz que permite movimento sem enroscar.', 'Feche o anel firme sem esmagar o fio.'],
              'Anel esmagado corta o fio; frouxo escorrega na primeira semana.',
              'Aplique 20 anéis em treino e confira tensão um a um.') },
          { titulo: 'Aplicação completa fio a fio', tipo: 'video', duracao_min: 110,
            descricao: 'Cabeça toda com distribuição e acabamento.',
            conteudo: textoAula('executar a aplicação completa com ritmo e conferência por quadrantes.',
              ['Avance por quadrantes conferindo caimento.', 'Distribua peso sem concentrar numa região.', 'Finalize com corte de integração e teste de movimento.'],
              'Peso concentrado gera tração localizada e queda.',
              'Cronometre 1 quadrante e projete o tempo total do atendimento.') },
        ],
      },
      {
        titulo: 'Módulo 2 — Manutenção e remoção',
        aulas: [
          { titulo: 'Manutenção: subir os anéis e repor perdas', tipo: 'texto', duracao_min: 55,
            descricao: 'Reposição, reposicionamento e prazo ideal.',
            conteudo: textoAula('manter o micro link com subida de anéis e reposição de mechas.',
              ['Abra o anel, suba até a distância correta e feche de novo.', 'Reponha mechas perdidas mantendo o volume.', 'Agende o retorno entre 6 e 8 semanas.'],
              'Anel descido demais enrosca e emaranha a raiz.',
              'Treine a subida de 20 anéis sem trocar o material.') },
          { titulo: 'Remoção segura e reaproveitamento', tipo: 'video', duracao_min: 45,
            descricao: 'Abertura do anel sem quebra e preparo para reaplicar.',
            conteudo: textoAula('remover preservando fio natural e material para reaplicação.',
              ['Abra o anel com o alicate próprio, sem puxar.', 'Deslize a mecha e confira o fio natural.', 'Higienize e organize o material por comprimento.'],
              'Puxar anel fechado arranca o fio de sustentação.',
              'Remova 20 anéis conferindo quantos fios naturais vieram junto: meta zero.') },
          { titulo: 'Problemas comuns e correções', tipo: 'texto', duracao_min: 40,
            descricao: 'Escorregamento, emaranhado e desconforto: diagnóstico e solução.',
            conteudo: textoAula('resolver os problemas do micro link sem perder a cliente.',
              ['Escorregando: revise mecha e pressão do anel.', 'Emaranhando: revise distância e orientação de escovação.', 'Desconforto: revise tensão e pontos de tração.'],
              'Desconforto relatado é sinal de tração: corrija no mesmo dia.',
              'Monte seu roteiro de atendimento de correção em 15 minutos.') },
        ],
      },
    ],
  },
  {
    slug: 'colorimetria-para-mega-hair',
    titulo: 'Colorimetria para Mega Hair',
    subtitulo: 'Colorir e personalizar com harmonia e segurança',
    descricao: 'Colorimetria aplicada ao mega hair: casar material e cabelo natural, matizar, corrigir reflexos e criar tons personalizados sem comprometer a fibra nem o fio da cliente.',
    nivel: 'Intermediário', preco: 247, carga_horas: 12, ordem: 4,
    foto_url: '/assets/fotos/curso-colorimetria.svg',
    modulos: [
      {
        titulo: 'Módulo 1 — Cor sem erro',
        aulas: [
          { titulo: 'Altura de tom e reflexo na prática', tipo: 'video', duracao_min: 40, preview: true,
            descricao: 'Ler a cor natural e a do material como uma colorista.',
            conteudo: textoAula('identificar altura e reflexo em luz natural, sem chute.',
              ['Compare mechas na cartela sob luz do dia.', 'Separe tom base de reflexo dominante.', 'Registre a leitura na ficha antes de misturar qualquer produto.'],
              'Luz amarela do salão engana: confira sempre na luz natural.',
              'Classifique 10 mechas diferentes e confira com a cartela.') },
          { titulo: 'Casar material e cabelo natural', tipo: 'texto', duracao_min: 45,
            descricao: 'Escolha e ajuste do material para harmonia perfeita.',
            conteudo: textoAula('harmonizar material e natural com mecha de prova e ajuste fino.',
              ['Teste o material ao lado do natural em luz natural.', 'Ajuste com matização leve, nunca com descoloração agressiva.', 'Confira raiz, meio e pontas: o material precisa acompanhar o degradê.'],
              'Material de cor única em cabelo com luzes aparece como bloco.',
              'Monte 3 harmonizações completas com registro fotográfico.') },
          { titulo: 'Matização e neutralização', tipo: 'video', duracao_min: 50,
            descricao: 'Amarelado, alaranjado e esverdeado sob controle.',
            conteudo: textoAula('neutralizar reflexos indesejados com tempo e diluição controlados.',
              ['Identifique o reflexo a neutralizar e seu oposto no círculo cromático.', 'Dilua e aplique com mecha de prova cronometrada.', 'Hidrate e confira o resultado seco, em luz natural.'],
              'Neutralizar demais apaga a cor e acinzenta.',
              'Corrija 2 mechas com reflexos diferentes e anote tempo e diluição.') },
        ],
      },
      {
        titulo: 'Módulo 2 — Personalização e segurança',
        aulas: [
          { titulo: 'Tons personalizados e efeito morena iluminada', tipo: 'texto', duracao_min: 55,
            descricao: 'Luzes no material e no natural em harmonia.',
            conteudo: textoAula('criar iluminado personalizado combinando natural e material.',
              ['Desenhe onde a luz entra: contorno, pontas e superfície.', 'Trabalhe o material fora da cabeça sempre que possível.', 'Integre com corte e finalização que mostram o efeito.'],
              'Iluminado sem desenho vira mancha.',
              'Desenhe o mapa de luz de 2 clientes fictícias.') },
          { titulo: 'Química segura: o que nunca fazer no material', tipo: 'video', duracao_min: 35,
            descricao: 'Limites da fibra e do cabelo processado.',
            conteudo: textoAula('proteger material e fio natural dos erros químicos mais caros.',
              ['Nunca descolora fibra sintética nem material já fragilizado.', 'Teste elasticidade antes de qualquer química.', 'Prefira escurecer e matizar a clarear.'],
              'Material derretido não tem conserto: teste antes, sempre.',
              'Monte sua lista de proibições químicas para afixar na bancada.') },
          { titulo: 'Precificação da coloração no mega', tipo: 'texto', duracao_min: 30,
            descricao: 'Cobrar a cor como serviço, não como favor.',
            conteudo: textoAula('precificar coloração e matização dentro do atendimento de mega.',
              ['Calcule produto por tubo e tempo de aplicação.', 'Ofereça a cor como opcional com preço fechado.', 'Registre fórmula na ficha para repetir o tom na manutenção.'],
              'Cor de graça vira obrigação em todo retorno.',
              'Precifique 3 cenários: matização, cor completa e iluminado.') },
        ],
      },
    ],
  },
  {
    slug: 'gestao-e-marketing-mega-hair',
    titulo: 'Gestão e Marketing para Mega Hair',
    subtitulo: 'Estratégias para atrair clientes e lotar sua agenda',
    descricao: 'Gestão e divulgação para profissionais de mega hair: precificação, agenda, WhatsApp que vende, Instagram de antes/depois, pacotes, manutenção recorrente e indicações. Para transformar técnica em negócio.',
    nivel: 'Todos os níveis', preco: 197, carga_horas: 10, ordem: 5,
    foto_url: '/assets/fotos/curso-gestao-marketing.svg',
    modulos: [
      {
        titulo: 'Módulo 1 — Agenda cheia com processo',
        aulas: [
          { titulo: 'O funil da cliente de mega hair', tipo: 'video', duracao_min: 30, preview: true,
            descricao: 'Da descoberta ao retorno: onde você perde cliente hoje.',
            conteudo: textoAula('enxergar seu funil completo e corrigir o vazamento maior.',
              ['Mapeie: descoberta, conversa, avaliação, aplicação, retorno.', 'Meça quantas conversas viram avaliação.', 'Corrija uma etapa por vez, começando pela maior perda.'],
              'Agenda vazia quase nunca é falta de técnica: é vazamento no funil.',
              'Desenhe seu funil com números reais da última semana.') },
          { titulo: 'WhatsApp que agenda sozinho', tipo: 'texto', duracao_min: 40,
            descricao: 'Respostas rápidas, catálogo e confirmação automática.',
            conteudo: textoAula('montar o atendimento de WhatsApp que responde e agenda em minutos.',
              ['Catálogo com serviços, preços a partir de e tempo.', 'Respostas rápidas para as 10 perguntas mais comuns.', 'Confirmação e lembrete automáticos antes do horário.'],
              'Demora de horas para responder entrega a cliente ao concorrente.',
              'Escreva suas 10 respostas rápidas prontas para colar.') },
          { titulo: 'Avaliação paga e sinal: fim das faltas', tipo: 'video', duracao_min: 35,
            descricao: 'Filtrar curiosos e proteger seu dia de trabalho.',
            conteudo: textoAula('implantar avaliação paga abatida e sinal nos serviços longos.',
              ['Avaliação com valor pequeno, abatido ao fechar o serviço.', 'Sinal Pix nos atendimentos longos, com política clara.', 'Comunique com leveza: é compromisso dos dois lados.'],
              'Sinal sem política escrita vira discussão: deixe tudo registrado.',
              'Escreva sua política de sinal e cancelamento em 5 linhas.') },
        ],
      },
      {
        titulo: 'Módulo 2 — Receita recorrente',
        aulas: [
          { titulo: 'Manutenção programada e pacotes', tipo: 'texto', duracao_min: 40,
            descricao: 'Transformar manutenção esporádica em receita previsível.',
            conteudo: textoAula('vender retorno garantido com pacote e lembrete preventivo.',
              ['Pacote aplicação + manutenções com desconto pequeno.', 'Lembrete de retorno antes de vencer o prazo.', 'Reagendamento em 1 toque na mensagem de retorno.'],
              'Desconto grande no pacote canibaliza o preço avulso.',
              'Monte seu pacote com preço e margem calculados.') },
          { titulo: 'Instagram de antes/depois que vende', tipo: 'video', duracao_min: 45,
            descricao: 'Foto honesta, processo e constância.',
            conteudo: textoAula('produzir conteúdo que prova seu trabalho sem depender de anúncio.',
              ['Mesma luz e ângulo no antes e depois.', 'Mostre bastidor: avaliação, aplicação, acabamento.', 'Constância vence perfeição: calendário simples e cumprido.'],
              'Filtro pesado gera expectativa impossível.',
              'Monte o calendário de 14 dias de conteúdo.') },
          { titulo: 'Indicação com recompensa e atacado regional', tipo: 'texto', duracao_min: 35,
            descricao: 'Cliente que traz cliente e venda para profissionais.',
            conteudo: textoAula('ativar indicações e a venda B2B para cabeleireiras da região.',
              ['Benefício para quem indica e para quem chega.', 'Preço de atacado para profissionais com quantidade mínima.', 'Registro de indicações para recompensar sem confusão.'],
              'Recompensa sem registro vira esquecimento e atrito.',
              'Desenhe sua campanha de indicação com regras em 5 linhas.') },
        ],
      },
    ],
  },
];

export const KIT_PRODUTO = {
  slug: 'kit-materiais-metodos-classicos',
  nome: 'Kit de materiais — Métodos Clássicos',
  descricao: 'Kit de treino do curso Mega Hair — Métodos Clássicos: cabeça de treino, mechas de prática, fitas adesivas, agulha e linha para ponto americano, cápsulas de queratina, pinça térmica, alicates e pentes. Preço editável no painel — conferir com a Carol.',
  preco: 149.9,
  fotos: ['/assets/fotos/curso-kit-materiais.svg'],
  estoque: 20,
};

async function seedKit(client) {
  const categoria = (await client.query(
    "select id from loja_categorias where slug = 'cuidados'")).rows[0];
  const r = await client.query(
    `insert into loja_produtos (slug, categoria_id, nome, descricao, preco, fotos, origem, status, prazo_entrega_dias_min, prazo_entrega_dias_max, estoque, ordem)
     values ($1,$2,$3,$4,$5,$6,'fisico','ativo',2,5,$7,90)
     on conflict (slug) do update set nome = excluded.nome, descricao = excluded.descricao,
       fotos = case when loja_produtos.fotos = '[]'::jsonb
         or loja_produtos.fotos::text like '%/assets/cursos/%' then excluded.fotos
         else loja_produtos.fotos end,
       status = 'ativo', atualizado_em = now()
     returning id`,
    [KIT_PRODUTO.slug, categoria?.id ?? null, KIT_PRODUTO.nome, KIT_PRODUTO.descricao,
     KIT_PRODUTO.preco, JSON.stringify(KIT_PRODUTO.fotos), KIT_PRODUTO.estoque]);
  return r.rows[0].id;
}

async function seedCursosExecutar(client) {
  const kitProdutoId = await seedKit(client);
  for (const c of CURSOS_SEED) {
    const r = await client.query(
      `insert into cursos (slug, titulo, subtitulo, descricao, nivel, preco, carga_horas, foto_url, status, ordem, kit_produto_id)
       values ($1,$2,$3,$4,$5,$6,$7,$8,'ativo',$9,$10)
       on conflict (slug) do update set titulo = excluded.titulo, subtitulo = excluded.subtitulo,
         descricao = excluded.descricao, nivel = excluded.nivel, carga_horas = excluded.carga_horas,
         foto_url = case when cursos.foto_url is null or cursos.foto_url = ''
           or cursos.foto_url like '/assets/cursos/%' then excluded.foto_url
           else cursos.foto_url end,
         ordem = excluded.ordem,
         kit_produto_id = excluded.kit_produto_id, atualizado_em = now()
       returning id`,
      [c.slug, c.titulo, c.subtitulo, c.descricao, c.nivel, c.preco, c.carga_horas,
       c.foto_url, c.ordem, c.kit ? kitProdutoId : null]);
    const cursoId = r.rows[0].id;
    const existentes = (await client.query(
      'select count(*)::int as t from curso_modulos where curso_id = $1', [cursoId])).rows[0].t;
    if (existentes > 0) continue; // grade preservada (progresso das alunas)
    for (const [mi, m] of c.modulos.entries()) {
      const mod = (await client.query(
        'insert into curso_modulos (curso_id, titulo, ordem) values ($1,$2,$3) returning id',
        [cursoId, m.titulo, mi])).rows[0];
      for (const [ai, a] of m.aulas.entries()) {
        await client.query(
          `insert into curso_aulas (modulo_id, titulo, descricao, tipo, video_url, conteudo_texto, duracao_min, ordem, gratuita_preview)
           values ($1,$2,$3,$4,$5,$6,$7,$8,$9)`,
          [mod.id, a.titulo, a.descricao ?? null, a.tipo, VIDEO_PLACEHOLDER,
           a.conteudo ?? null, a.duracao_min ?? 0, ai, a.preview === true]);
      }
    }
  }
  // Cupom de curso de exemplo (editável no painel; escopo curso).
  await client.query(
    `insert into loja_cupons (codigo, tipo, valor, minimo, escopo) values ('ALUNA10','percentual',10,0,'curso')
     on conflict (codigo) do update set tipo = excluded.tipo, valor = excluded.valor,
       minimo = excluded.minimo, escopo = excluded.escopo, ativo = true, atualizado_em = now()`);
  const totalAulas = CURSOS_SEED.reduce(
    (acc, c) => acc + c.modulos.reduce((a2, m) => a2 + m.aulas.length, 0), 0);
  console.log(`[seed-cursos] ${CURSOS_SEED.length} cursos, ${totalAulas} aulas, kit vinculado ao Métodos Clássicos. Preços 2–5 e vídeos aguardam conferência da Carol.`);
}

export async function seedCursos(clientExistente = null) {
  if (clientExistente) return seedCursosExecutar(clientExistente);
  return transacao(seedCursosExecutar);
}

const executadoDireto = process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1];
if (executadoDireto) {
  if (!process.env.DATABASE_URL) {
    console.error('[seed-cursos] DATABASE_URL não definida. Nada foi feito.');
    process.exit(1);
  }
  seedCursos()
    .then(() => fecharPool())
    .catch(async (err) => {
      console.error('[seed-cursos] falhou:', err.message);
      await fecharPool();
      process.exit(1);
    });
}
