---
gallery:
  - src: /projects/life-board/dashboard-1920.jpg
    alt: "Painel com resumo do dia, contribuições no GitHub, agenda e foco do dia"
    caption: "Painel: tarefas, hábitos, agenda e GitHub do dia em widgets que a pessoa organiza como quiser."
  - src: /projects/life-board/calendar-1920.jpg
    alt: "Calendário semanal com eventos coloridos e a linha do horário atual"
    caption: "Calendário: a semana em um só lugar, com sincronização opcional com o Google Agenda."
  - src: /projects/life-board/tasks-1920.jpg
    alt: "Quadro de tarefas com cartões coloridos, prazos, prioridades e etiquetas"
    caption: "Tarefas: quadro com prazo, prioridade, etiquetas, checklists e filtros."
  - src: /projects/life-board/goals-1920.jpg
    alt: "Metas com progresso, prazo e indicação de risco"
    caption: "Metas: o progresso sai das etapas, tarefas e hábitos ligados a cada meta, e o app avisa quando o ritmo não basta para o prazo."
  - src: /projects/life-board/habits-1920.jpg
    alt: "Hábitos do dia com meta diária, sequência e acompanhamento semanal"
    caption: "Hábitos: meta diária, sequência e correção de dias anteriores."
  - src: /projects/life-board/pages-1920.jpg
    alt: "Página em Markdown aberta ao lado da árvore de pastas"
    caption: "Páginas: textos em Markdown organizados em pastas, guardados como arquivos no computador."
  - src: /projects/life-board/github-1920.jpg
    alt: "Tela do GitHub com contribuições, repositórios recentes e pull requests"
    caption: "GitHub: pull requests e issues que pedem atenção. Todas as telas usam dados fictícios."
---

## Contexto

Minha rotina estava espalhada: tarefas em um app, agenda em outro, hábitos em um terceiro e anotações soltas. O Life Board junta tudo em um aplicativo desktop, e as partes conversam entre si: uma tarefa conta para uma meta, um evento aparece no painel e uma ideia vira tarefa.

Os dados ficam no computador da pessoa, sem conta e sem servidor meu no meio. Isso muda o tipo de problema a resolver. Não há deploy para corrigir um erro às pressas: cada versão precisa abrir o banco que já existe na máquina de quem atualiza, funcionar sem internet e gastar pouca memória, porque o app pode passar o dia aberto na bandeja.

O app é distribuído para Linux, em DEB e AppImage. O [site do projeto](https://lifeboard.nathanmota.dev) tem um vídeo e demonstrações interativas.

## Arquitetura

![Diagrama de arquitetura do Life Board](/projects/life-board/architecture.pt.svg)

*A interface fala por HTTP com uma API que roda na própria máquina. As integrações com Google Agenda e GitHub são opcionais.*

| Parte | Papel |
|---|---|
| React | Interface, com TanStack Router, React Query, Tailwind e shadcn/ui |
| Electron | Janela, bandeja, atalhos, notificações e atualizações |
| API em Rust | Regras de negócio, validação e sincronização, com axum |
| SQLite e arquivos | Dados no banco, uploads e páginas em disco |

O Electron inicia a API como um processo separado, em uma porta livre de `127.0.0.1`, e ela se encerra sozinha quando o app fecha. A interface não acessa o Node diretamente: só enxerga as funções que o preload expõe.

## Decisões técnicas

### Trocar o back-end de Node para Rust sem perder dados

A primeira versão da API era em Node, com Fastify e Drizzle. Só esse processo ocupava cerca de 80 MB, muito para um app que fica em segundo plano. Reescrevi a API em Rust, e o requisito era que **ninguém percebesse a troca**.

- **Testes primeiro:** os 175 casos de teste do back-end foram traduzidos para Rust antes da implementação e ativados conforme cada módulo ficava pronto.
- **Respostas gravadas:** a API antiga gerou um banco de exemplo e 41 respostas de referência, que a nova precisa reproduzir.
- **Comparação lado a lado:** as duas APIs receberam 5.502 requisições idênticas, válidas e malformadas, em dois fusos horários. Comparei as respostas e o banco no final.
- **Dados existentes:** as migrations mantêm os mesmos hashes do Drizzle, e os segredos cifrados pelo Node continuam abrindo.

A comparação encontrou diferenças que os testes não pegavam, como uploads com acento no nome, que falhavam, e limites de texto que contavam emojis de outro jeito. Ela também revelou um bug antigo na busca da versão em Node, que devolvia itens já excluídos.

| Memória do processo da API | Node | Rust |
|---|---:|---:|
| Janela recém-aberta | 82,9 MB | 13,4 MB |
| Depois de 5 minutos | 76,5 MB | 13,8 MB |

### Por que o app continua em Electron

Com a API em Rust, o passo natural parecia ser trocar o Electron por **Tauri**. Antes de migrar tudo, fiz um protótipo com critérios de aprovação definidos e medi os dois na minha máquina, com Linux, Wayland e placa NVIDIA.

| Medida | Electron | Tauri |
|---|---:|---:|
| Memória após 5 minutos | 449 MB | 529 MB |
| Abertura até o painel | 607 ms | 1.025 ms |
| Fluidez média | 178 fps | 61 fps |

O Tauri usa o WebKitGTK no Linux, que nessa configuração desliga a aceleração por GPU. A tabela mostra o Tauri com a GPU forçada; no modo padrão, a memória caía para 352 MB, mas a rolagem piorava de forma visível. Os números valem para essa máquina, e não para todo caso, mas bastaram para **encerrar a migração** e investir no próprio Electron.

O ganho veio de outro lugar: fechar o app para a bandeja passou a destruir a janela, em vez de só escondê-la. Nos testes, isso reduziu o total em segundo plano de 327 MB para 224 MB, e reabrir leva cerca de 0,2 segundo.

### Google Agenda nas duas direções

Toda mudança é gravada primeiro no banco local e responde na hora. Um processo em segundo plano envia depois ao Google, então o calendário funciona sem internet.

- **Edições agrupadas:** várias mudanças no mesmo evento viram um único envio, com os valores finais.
- **Conflitos:** cada alteração leva a versão que o app conhecia (`If-Match`). Se o evento mudou no Google nesse meio-tempo, o Google vence e a pessoa é avisada.
- **Falha no meio não apaga nada:** um evento só é removido por não existir mais no Google depois que todas as páginas da agenda chegaram.
- **Novas tentativas:** sem rede ou acima do limite de requisições, a mudança continua pendente e é reenviada com intervalos crescentes.

O login usa OAuth 2.0 com PKCE e abre no navegador padrão, e não em uma janela embutida, que o Google bloqueia.

### Segredos protegidos pelo sistema

O token do GitHub e as credenciais do Google são gravados com **AES-256-GCM**. A chave fica protegida pelo chaveiro do sistema operacional, e o Electron a entrega à API pela entrada padrão, nunca por argumento ou variável de ambiente, que outros processos poderiam ler. Sem um chaveiro de verdade no Linux, o app prefere não abrir a guardar a chave sem proteção.

## Qualidade e entrega

- Mais de 400 testes em **Rust**, além de testes de interface e do Electron com **Vitest**.
- 117 testes E2E com **Playwright** no aplicativo real, com banco, criptografia e chaveiro de verdade e servidores locais no lugar do GitHub e do Google.
- *Quality gate* em cada pull request: a cobertura não pode cair, 80% das linhas alteradas precisam de teste e uma perda de desempenho acima de 20% bloqueia o merge.
- Releases pelo **GitHub Actions**, com atualização dentro do app: o pacote é verificado, e nada é baixado ou instalado sem a pessoa pedir.
