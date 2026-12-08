---
gallery:
  - src: /projects/ticketing-platform/home-1920.jpg
    alt: "Página inicial do Ticketer com evento em destaque, busca e lista de próximos eventos"
    caption: "Descoberta de eventos: destaques, busca por nome, cidade e data e filtro por categoria."
  - src: /projects/ticketing-platform/seat-map-1920.jpg
    alt: "Mapa de assentos com lugares livres, ocupados, selecionados e fora de venda"
    caption: "Mapa de assentos ao vivo: os lugares mudam na tela por SSE quando alguém reserva ou solta um ingresso. A fileira C pertence ao próximo lote e ainda não está à venda."
  - src: /projects/ticketing-platform/checkout-1920.jpg
    alt: "Checkout com contagem regressiva, lista de ingressos e formulário de pagamento do Stripe"
    caption: "Checkout: os assentos ficam presos por 10 minutos enquanto a pessoa paga com cartão ou Pix. Na foto, o cartão de teste do Stripe."
  - src: /projects/ticketing-platform/booking-confirmed-1920.jpg
    alt: "Compra confirmada com os dados do pedido e o ingresso"
    caption: "Compra confirmada: a página espera o webhook do Stripe e se atualiza sozinha quando o pagamento é aprovado."
  - src: /projects/ticketing-platform/organizer-venue-1920.jpg
    alt: "Formulário de novo local com setores de assentos marcados e de pista"
    caption: "Organizador, cadastro do local: setores com fileiras e assentos numerados ou pista por capacidade."
  - src: /projects/ticketing-platform/organizer-event-1920.jpg
    alt: "Formulário de novo evento com flyer, categoria, local, data e prévia"
    caption: "Organizador, criação do evento: flyer enviado direto ao Cloudflare R2, dados do evento e prévia de como ele aparece na listagem."
  - src: /projects/ticketing-platform/organizer-batches-1920.jpg
    alt: "Tela de ingressos com lotes e preços por setor"
    caption: "Organizador, lotes e preços: cada setor é dividido em lotes, e o próximo só abre quando o atual esgota."
  - src: /projects/ticketing-platform/organizer-publish-1920.jpg
    alt: "Revisão do evento com lista de verificação e botão de publicar"
    caption: "Organizador, revisão e publicação: o evento fica como rascunho até passar pela lista de verificação e ser publicado."
  - src: /projects/ticketing-platform/admin-users-1920.jpg
    alt: "Tela de administração com a lista de usuários e seus papéis"
    caption: "Administração: contas e papéis de admin, organizador e cliente."
---

## Contexto

Na abertura de vendas de um show grande, duas coisas acontecem ao mesmo tempo: dezenas de milhares de pessoas abrem a mesma página, e milhares delas disputam os mesmos assentos. A primeira é um problema de leitura, que se resolve com cache e mais instâncias. A segunda é um problema de escrita concentrada nas mesmas linhas do banco, e essa não escala só adicionando máquina.

O Ticketer é uma plataforma de venda de ingressos construída em torno desse pico. O cliente encontra o evento, passa pela fila virtual quando ela está cheia, escolhe o assento num mapa ao vivo e paga com cartão ou Pix. O organizador cadastra locais, setores, eventos e lotes, e o admin cuida das contas. A regra que guiou o projeto é simples: **o mesmo assento nunca pode ser vendido duas vezes**, mesmo com parte da infraestrutura fora do ar.

O desafio do projeto está no back-end, e é dele que esta página trata: a [API em .NET](https://github.com/nathanmota-dev/ticketing-platform). A [interface em Angular](https://github.com/nathanmota-dev/ticketing-platform-ui) consome essa API, com áreas separadas para cliente, organizador e admin.

## Arquitetura

![Diagrama de arquitetura do back-end do Ticketer](/projects/ticketing-platform/architecture.png)

*Arquitetura do back-end.*

A arquitetura parte de como o tráfego se comporta na abertura de vendas, e trata leitura e escrita de formas diferentes:

- **A leitura cresce adicionando peças.** O CDN e o cache no Redis seguram os eventos mais acessados, que são o mesmo dado para todo mundo. A API não guarda estado de negócio em memória e ganha instâncias atrás do load balancer.
- **A escrita tem um teto.** A fila virtual limita quantas pessoas compram ao mesmo tempo, o lock no Redis barra a disputa pelo mesmo assento, e o PostgreSQL dá a palavra final.

| Componente | Papel |
|---|---|
| CDN e load balancer | TLS, cache das leituras públicas, limite de requisições por IP e distribuição entre as instâncias |
| API .NET | Autenticação, eventos, reservas, pagamentos e uploads, em N instâncias iguais |
| PostgreSQL | Fonte da verdade de eventos, ingressos, reservas e sessões |
| Redis | Ticket lock, fila virtual, cache de eventos e rate limit por usuário |
| RabbitMQ | Mudanças de assento entre instâncias e expiração das reservas |
| Stripe | Cartão e Pix, com confirmação por webhook |
| Cloudflare R2 | Flyers dos eventos, enviados direto pelo cliente |
| OpenTelemetry e Grafana | Traces, métricas e logs |

A API é um **monólito modular**, e não um conjunto de microsserviços. Microsserviços ajudam vários times a fazer deploy separado, e aqui a escala vem de várias instâncias iguais da mesma API. A busca também ficou no PostgreSQL, com índice trigram, porque os filtros de nome, cidade, categoria e data não justificam manter um Elasticsearch sincronizado.

Cache de eventos, RabbitMQ e fila virtual são ligados por *feature flags*. Assim o mesmo código roda na arquitetura completa ou num perfil enxuto e barato, que é o pensado para a demo publicada: uma instância, com as três flags desligadas.

## Decisões técnicas

### Nenhum assento vendido duas vezes

A reserva passa por duas camadas, cada uma com um papel:

- **Ticket lock no Redis, o porteiro:** quem perde a disputa recebe `409` antes de gastar uma transação e uma conexão do banco. O lock dura o mesmo que a reserva, e só o dono consegue soltá-lo, com um script Lua.
- **PostgreSQL, quem decide:** um update condicional com `FOR UPDATE SKIP LOCKED` reserva todos os ingressos pedidos ou nenhum. Quem encontra a linha ocupada desiste na hora, em vez de esperar segurando uma conexão.

O Redis é *fail-open*: se cair, a reserva segue só com o banco, que continua impedindo a venda duplicada. Uma reserva vencida também não depende de *job* para ser liberada, porque um hold expirado já conta como livre na próxima consulta.

### Lotes de ingressos

O organizador não cria ingressos um a um. Ele divide cada setor em lotes com preço próprio, e a API gera os ingressos em massa, com SQL, na mesma transação do lote. Só o lote de menor número com ingresso livre está à venda, e a própria reserva aplica essa regra. Se uma reserva expira e devolve um ingresso do lote anterior, ele volta a ser o lote à venda.

### Fila virtual

O banco tem um limite de conexões, então a fila deixa no máximo N pessoas comprando ao mesmo tempo. Ela é global, e não por evento, porque o limite protegido é o do banco, que é um só.

- **Só aparece quando enche:** com vaga livre, a pessoa é admitida na mesma requisição e vai direto para o mapa.
- **Admissão atômica:** um script Lua limpa os passes vencidos, conta as vagas e admite os próximos. Duas instâncias nunca admitem duas pessoas para a mesma vaga.
- **Sem processo em segundo plano:** a fila anda quando alguém entra ou consulta a posição, e quem fecha a página perde o lugar por inatividade.

### Assentos em tempo real

Depois do commit de uma reserva, a API publica a mudança numa exchange *fanout* do **RabbitMQ**. Cada instância tem a própria fila e repassa a mudança por **SSE** a quem está com aquele mapa aberto.

O cuidado maior foi não deixar o mapa desatualizado. O navegador só carrega os assentos depois do evento `ready`, quando já está inscrito no stream, e assim não perde o que mudou no meio do caminho. Se o cliente ficar lento ou o broker reconectar, um evento `resync` manda carregar o mapa de novo. Se a mensagem se perder, o pior caso é um `409` na hora de reservar.

O RabbitMQ também cuida do fim da reserva: uma mensagem com TTL cai na *dead-letter exchange* quando o prazo vence, e um consumer expira a compra e avisa que os assentos voltaram.

### Pagamento confirmado pelo webhook

O cartão nunca passa pela API: o navegador paga direto no **Stripe** com Stripe.js. Quem confirma a compra é o webhook assinado, e não a resposta do checkout, porque no Pix o pagamento pode acontecer minutos depois, no app do banco.

Isso abre um caso delicado, o do pagamento que chega quando a reserva já perdeu os assentos. Nesse caso a API estorna automaticamente. Criação e estorno usam chaves de idempotência, então uma repetição não cobra nem devolve duas vezes.

### Segurança em camadas

- **Row-level security** no PostgreSQL para compras e pagamentos: uma query que esqueça o filtro por usuário não devolve dados de outra pessoa.
- **Rate limit por usuário** na reserva e na entrada da fila, contado no Redis para valer entre todas as instâncias.
- **Upload direto para o Cloudflare R2** com URL pré-assinada. A API não recebe o arquivo, mas confere dono, tipo e tamanho antes de ligá-lo ao evento.

## Teste de carga

Medi a arquitetura com **k6**, com um nginx no papel de CDN e load balancer na frente de 3 réplicas da API.

| Leitura, 200 usuários sem pausa | Req/s | p95 da página do evento |
|---|---:|---:|
| Com o cache da borda | 40.630 | 12,5 ms |
| Só com o cache no Redis | 4.658 | 139 ms |
| Sem cache, direto no PostgreSQL | 693 | 544 ms |

Na simulação de abertura de vendas, **1.000 pessoas disputaram 500 assentos**. O evento esgotou em 9,6 segundos, com 3.827 conflitos respondidos com `409`, nenhum erro e **nenhum assento vendido duas vezes**, conferido no banco.

Tudo rodou numa máquina só, dividindo a CPU com o próprio k6, então valem as proporções entre os cenários, e não os números absolutos.

O teste também encontrou dois bugs, já corrigidos: o pool de conexões das 3 réplicas somado passava do limite do PostgreSQL, e um timeout do Redis virava erro `500` em vez de cair no banco. Ele mostrou ainda o próximo gargalo, que é o mapa de assentos: cada pessoa que perde a disputa recarrega o mapa inteiro.

## Qualidade e entrega

- Mais de 450 testes na API com **xUnit**. Os de concorrência rodam contra PostgreSQL e Redis reais com **Testcontainers**.
- Traces, métricas e logs com **OpenTelemetry**, visualizados no Grafana.
- **GitHub Actions** na API com build, formatação, testes e validação do Terraform. Na `main`, o pipeline aplica as migrations e publica no Heroku.
- Infraestrutura de borda no Cloudflare descrita em **Terraform** e coberta por testes.
