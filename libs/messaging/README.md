# messaging

Mọi thứ các service dùng chung khi nói chuyện với nhau qua TCP và RabbitMQ.

- `@org/messaging/scoring-competition.contract`: scoring và competition nói **gì** với nhau (tên lệnh, tên queue, khuôn dữ liệu, khuôn lỗi). Không import gì.
- `@org/messaging/rabbitmq-tcp.transport`: gửi nhận **thế nào** (`quorumQueueOptions`, `QuorumRmqServer`, `RmqSettleFilter`, `isBusinessError`, `isConsumeMessage`, `RpcErrorCodeFilter`, `createRpcValidationPipe`). Quy tắc RabbitMQ ở `rules/ha-tang-docker.md` mục RabbitMQ.
