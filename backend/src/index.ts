import http from 'http';
import { app, log } from './app';
import { config } from './config';
import { attachWs } from './ws';

const server = http.createServer(app);
attachWs(server);
server.listen(config.PORT, () => log.info(`API + WebSocket listening on :${config.PORT}`));
