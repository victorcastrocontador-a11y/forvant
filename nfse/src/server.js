import { criarPool, migrar } from './db.js';
import { iniciarSegredos } from './segredos.js';
import { iniciarAuth } from './auth.js';
import { criarApp } from './app.js';

iniciarSegredos();
iniciarAuth();
const pool = criarPool();
await migrar(pool);
const app = criarApp({ pool });
const porta = Number(process.env.PORT || 3000);
const servidor = app.listen(porta, () => console.log(`NFS-e rodando em http://localhost:${porta}`));

const encerrar = () => {
  servidor.close(() => pool.end().then(() => process.exit(0)));
  setTimeout(() => process.exit(0), 10000).unref();
};
process.on('SIGTERM', encerrar);
process.on('SIGINT', encerrar);
