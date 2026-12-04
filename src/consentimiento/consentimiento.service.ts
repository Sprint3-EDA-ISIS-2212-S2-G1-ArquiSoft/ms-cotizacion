import {
  ForbiddenException,
  Injectable,
  Logger,
  OnModuleInit,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { Sobre } from '../eventos/sobre';
import { ScoreCacheService } from '../resiliencia/score-cache.service';
import { ConsentimientoRevocado } from './consentimiento-revocado.entity';

export interface ConsentimientoRevocadoData {
  clienteId: string;
  documento?: string;
  motivo?: string;
  revocadoEn?: string;
  versionConsentimiento?: number;
}

@Injectable()
export class ConsentimientoService implements OnModuleInit {
  private readonly logger = new Logger(ConsentimientoService.name);
  private readonly revocados = new Set<string>();

  private revocacionesRecibidas = 0;
  private cachesPurgadas = 0;
  private eventosDuplicados = 0;
  private bloqueos403 = 0;
  private ultimoLagMs: number | null = null;
  private historialLagsMs: number[] = [];

  constructor(
    @InjectRepository(ConsentimientoRevocado)
    private readonly repo: Repository<ConsentimientoRevocado>,
    private readonly scoreCache: ScoreCacheService,
  ) {}

  async onModuleInit(): Promise<void> {
    const filas = await this.repo.find({ select: { clienteId: true } });
    for (const fila of filas) {
      this.revocados.add(fila.clienteId);
    }
    this.logger.log(
      `Cargados ${this.revocados.size} consentimientos revocados en memoria`,
    );
  }

  verificarNoRevocado(clienteId: string): void {
    if (this.revocados.has(clienteId)) {
      this.bloqueos403++;
      throw new ForbiddenException(
        'Consentimiento Open Finance revocado para este cliente',
      );
    }
  }

  async registrarRevocacion(
    sobre: Sobre<ConsentimientoRevocadoData>,
  ): Promise<void> {
    const { clienteId, documento, revocadoEn, versionConsentimiento } =
      sobre.data;
    if (!clienteId) {
      throw new Error('Evento identidad.ConsentimientoRevocado sin clienteId');
    }

    const existentePorEvento = await this.repo.findOne({
      where: { ultimoEventId: sobre.eventId },
    });
    if (existentePorEvento) {
      this.eventosDuplicados++;
      this.revocados.add(clienteId);
      return;
    }

    const version = versionConsentimiento ?? 1;
    const fechaRevocacion = revocadoEn
      ? new Date(revocadoEn)
      : new Date(sobre.occurredAt);

    const existenteCliente = await this.repo.findOne({ where: { clienteId } });
    if (existenteCliente) {
      if (existenteCliente.versionConsentimiento > version) {
        this.eventosDuplicados++;
        return;
      }
      existenteCliente.documento = documento ?? existenteCliente.documento;
      existenteCliente.ultimoEventId = sobre.eventId;
      existenteCliente.versionConsentimiento = version;
      existenteCliente.revocadoEn = fechaRevocacion;
      await this.repo.save(existenteCliente);
    } else {
      await this.repo.save(
        this.repo.create({
          clienteId,
          documento: documento ?? null,
          ultimoEventId: sobre.eventId,
          versionConsentimiento: version,
          revocadoEn: fechaRevocacion,
        }),
      );
    }

    this.revocados.add(clienteId);
    this.revocacionesRecibidas++;

    if (documento) {
      const purgada = await this.scoreCache.invalidar(documento);
      if (purgada) this.cachesPurgadas++;
    }

    const lagMs = Math.max(0, Date.now() - fechaRevocacion.getTime());
    this.ultimoLagMs = lagMs;
    this.historialLagsMs.push(lagMs);
    if (this.historialLagsMs.length > 2000) {
      this.historialLagsMs.shift();
    }

    this.logger.log(
      `Revocacion aplicada en Cotizacion: cliente=${clienteId}, eventId=${sobre.eventId}, lag=${lagMs} ms`,
    );
  }

  async listarRevocados(): Promise<ConsentimientoRevocado[]> {
    return this.repo.find({ order: { recibidoEn: 'DESC' } });
  }

  async limpiarParaPruebas(): Promise<{ ok: true }> {
    await this.repo.clear();
    this.revocados.clear();
    this.revocacionesRecibidas = 0;
    this.cachesPurgadas = 0;
    this.eventosDuplicados = 0;
    this.bloqueos403 = 0;
    this.ultimoLagMs = null;
    this.historialLagsMs = [];
    return { ok: true };
  }

  obtenerMetricas() {
    const ordenados = [...this.historialLagsMs].sort((a, b) => a - b);
    const pct = (p: number) =>
      ordenados.length === 0
        ? null
        : ordenados[
            Math.min(ordenados.length - 1, Math.floor((ordenados.length - 1) * p))
          ];
    return {
      clientesRevocadosEnMemoria: this.revocados.size,
      revocacionesRecibidas: this.revocacionesRecibidas,
      cachesPurgadas: this.cachesPurgadas,
      eventosDuplicados: this.eventosDuplicados,
      bloqueos403: this.bloqueos403,
      ultimoLagMs: this.ultimoLagMs,
      lagP50Ms: pct(0.5),
      lagP95Ms: pct(0.95),
      lagMaxMs: ordenados.length ? ordenados[ordenados.length - 1] : null,
    };
  }
}
