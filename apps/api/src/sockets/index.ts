import { Server } from 'socket.io';
import { verifyAccessToken } from '../lib/jwt';
import prisma from '../lib/prisma';
import { restaurantLicenseStatus } from '../lib/restaurant-license';

export function registerSocketHandlers(io: Server) {
  io.use(async (socket, next) => {
    try {
      if (!restaurantLicenseStatus().valid) { next(new Error('LICENSE_REQUIRED')); return; }
      const token = socket.handshake.auth?.token;
      if (typeof token !== 'string') throw new Error('Missing token');
      const claims = verifyAccessToken(token);
      const user = await prisma.user.findUnique({ where: { id: claims.userId } });
      if (!user?.isActive) throw new Error('Inactive user');
      socket.data.role = user.role;
      next();
    } catch { next(new Error('Authentication required')); }
  });
  const licenseTimer = setInterval(() => {
    const status = restaurantLicenseStatus();
    if (!status.valid) {
      io.emit('license:blocked', { reason: status.reason });
      io.disconnectSockets(true);
    }
  }, 1000);
  licenseTimer.unref();
  io.engine.on('close', () => clearInterval(licenseTimer));
  io.on('connection', (socket) => {
    const canPos = socket.data.role !== 'KITCHEN';
    console.log(`[Socket] Client connected: ${socket.id}`);

    // Join rooms based on role or name
    socket.on('join:kds', () => {
      socket.join('kds');
      console.log(`[Socket] ${socket.id} joined KDS room`);
    });

    socket.on('join:pos', () => {
      if (canPos) socket.join('pos');
      console.log(`[Socket] ${socket.id} joined POS room`);
    });

    socket.on('join', (room: string) => {
      if (room === 'kds' || (room === 'pos' && canPos)) {
        socket.join(room);
        console.log(`[Socket] ${socket.id} joined ${room} room`);
      }
    });

    // Join a specific kitchen station room so that KDS screens
    // only subscribed to one station receive targeted events.
    socket.on('join:station', (stationId: string) => {
      if (stationId) {
        socket.join(`station:${stationId}`);
        console.log(`[Socket] ${socket.id} joined station room: station:${stationId}`);
      }
    });

    // Leave a specific kitchen station room (e.g. when switching stations)
    socket.on('leave:station', (stationId: string) => {
      if (stationId) {
        socket.leave(`station:${stationId}`);
        console.log(`[Socket] ${socket.id} left station room: station:${stationId}`);
      }
    });

    // Also auto-join both pos and kds by default for unified app experience
    socket.join('kds');
    if (canPos) socket.join('pos');

    socket.on('disconnect', () => {
      console.log(`[Socket] Client disconnected: ${socket.id}`);
    });
  });
}
