// Render.com Deployment Entry Point
const startServer = require('./server/server');
const PORT = process.env.PORT || 3456;

startServer(PORT).then(() => {
    console.log(`[Render] RestroMate POS running on port ${PORT}`);
}).catch((err) => {
    console.error('[Render] Failed to start server:', err);
    process.exit(1);
});
