import { Injectable, Logger, OnModuleDestroy } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { InjectRepository } from '@nestjs/typeorm';
import { randomUUID } from 'node:crypto';
import { hostname } from 'node:os';
import { QueryFailedError, Repository } from 'typeorm';
import { PublicadorEventosService } from '../eventos/publicador-eventos.service';
import { crearSobre, Sobre } from '../eventos/sobre';
import { OpenDataScoreService } from '../resiliencia/open-data-score.service';
import {
  CreditoOriginadoData,
  OfertaGeneradaData,
  TIPO_OFERTA_GENERADA,
} from './eventos-perfilamiento';
import { OfertaVidaHipotecario } from './oferta.entity';

/** Codigo de Postgres para violacion de UNIQUE. */
const UNIQUE_VIOLATION = '23505';

/** Tasa mensual base del seguro de vida deudor sobre el saldo (0,045 %). */
const TASA_MENSUAL_BASE = 0.00045;
/** Descuento maximo por buen score de Open Data (30 %), igual que la cotizacion. */
const DESCUENTO_MAXIMO = 0.3;

const contadoresVacios = () => ({
  procesadas: 0,
  duplicadas: 0,
  degradadas: 0,
  lagMsSuma: 0,
  lagMsMax: 0,
});

export interface ResultadoPerfilamiento {
  oferta: OfertaGeneradaData;
  /** false si la oferta ya existia (evento repetido). */
  nueva: boolean;
}

/**
 * Perfilamiento y oferta de vida hipotecario (journey 5 del enunciado).
 *
 * La MISMA logica la usan:
 *  - el worker (modo eda), a partir del evento CreditoOriginado de SQS;
 *  - POST /perfilamientos (modo sync, linea base del experimento).
 *
 * Reusa OpenDataScoreService del ASR de disponibilidad: timeout, circuit
 * breaker, score en cache o por defecto. Si no hay score fresco, la oferta
 * sale igual y queda marcada perfilDegradado = true.
 *
 * PERFILAMIENTO_COSTO_MS simula el costo de CPU del modelo de riesgo (en la
 * vida real combina varias fuentes Open Data/Open Finance). Es lo que hace que
 * el modo sync compita de verdad con la cotizacion en linea.
 */
@Injectable()
export class PerfilamientoService implements OnModuleDestroy {
  private readonly logger = new Logger('Perfilamiento');
  private readonly replica = hostname();
  private readonly costoMs: number;
  private readonly topicArn?: string;
  private ventana = contadoresVacios();
  private readonly timer: NodeJS.Timeout;

  constructor(
    config: ConfigService,
    @InjectRepository(OfertaVidaHipotecario)
    private readonly ofertas: Repository<OfertaVidaHipotecario>,
    private readonly openDataScore: OpenDataScoreService,
    private readonly publicador: PublicadorEventosService,
  ) {
    this.costoMs = Number(config.get<string>('PERFILAMIENTO_COSTO_MS', '0'));
    this.topicArn = config.get<string>('SNS_TOPIC_OFERTA_GENERADA_ARN');
    const segundos = Number(config.get<string>('METRICAS_INTERVALO_S', '10'));
    this.timer = setInterval(() => this.volcar(), segundos * 1000);
    this.timer.unref();
  }

  /**
   * Procesa un CreditoOriginado. Idempotente por eventId y por originacionId.
   * En modo eda publica (o re-publica) OfertaVidaHipotecarioGenerada; si la
   * publicacion falla, lanza y el mensaje de SQS no se borra.
   */
  async procesar(
    sobre: Sobre<CreditoOriginadoData>,
    modo: 'eda' | 'sync',
  ): Promise<ResultadoPerfilamiento> {
    let fila = await this.buscarExistente(sobre);
    let nueva = false;

    if (!fila) {
      const calculada = await this.calcular(sobre, modo);
      try {
        await this.ofertas.insert(calculada);
        fila = calculada;
        nueva = true;
      } catch (error) {
        // Carrera: otro worker inserto la misma originacion entre el SELECT y
        // el INSERT. Gana la fila que ya esta guardada.
        if (this.esDuplicado(error)) {
          fila = await this.buscarExistente(sobre);
        }
        if (!fila) throw error;
      }
    }

    const oferta = this.aEvento(fila);
    if (nueva) {
      this.contarNueva(fila);
    } else {
      this.ventana.duplicadas++;
    }

    if (modo === 'eda') {
      // Tambien si NO es nueva: si el worker murio despues de guardar y antes
      // de publicar, esta re-publicacion es lo que evita perder la oferta.
      // eventoOfertaId es estable, asi que los consumidores deduplican.
      await this.publicador.publicar(
        this.topicArn,
        crearSobre({
          type: TIPO_OFERTA_GENERADA,
          producer: 'cotizacion',
          actor: fila.socioId,
          eventId: fila.eventoOfertaId,
          correlationId: fila.correlationId,
          occurredAt: fila.generadaEn,
          data: oferta,
        }),
      );
    }
    return { oferta, nueva };
  }

  private async calcular(
    sobre: Sobre<CreditoOriginadoData>,
    modo: 'eda' | 'sync',
  ): Promise<OfertaVidaHipotecario> {
    const d = sobre.data;

    let score = 0;
    let origenScore: OfertaVidaHipotecario['origenScore'] = 'DEFECTO';
    if (d.aceptaOpenData) {
      const resultado = await this.openDataScore.obtenerScore(
        d.documento,
        d.socioId,
      );
      score = resultado.score;
      origenScore = resultado.origen;
    }

    this.modeloDeRiesgo();

    // Prima mensual = saldo x tasa base x ajuste por plazo x descuento por
    // score. Plazos largos pesan un poco mas (mas anos de exposicion).
    const factorPlazo = Math.min(
      1.3,
      Math.max(0.8, 1 + (d.plazoMeses / 12 - 15) * 0.01),
    );
    const descuento =
      (Math.max(0, Math.min(score, 100)) / 100) * DESCUENTO_MAXIMO;
    const prima =
      d.montoCredito * TASA_MENSUAL_BASE * factorPlazo * (1 - descuento);

    return this.ofertas.create({
      id: randomUUID(),
      eventId: sobre.eventId,
      eventoOfertaId: randomUUID(),
      originacionId: d.originacionId,
      socioId: d.socioId,
      referenciaCredito: d.referenciaCredito,
      montoCredito: d.montoCredito.toFixed(2),
      plazoMeses: d.plazoMeses,
      primaMensual: prima.toFixed(2),
      sumaAsegurada: d.montoCredito.toFixed(2),
      score,
      origenScore,
      perfilDegradado: origenScore !== 'OPEN_DATA',
      modo,
      worker: this.replica.slice(0, 64),
      correlationId: sobre.correlationId,
      originadaEn: new Date(sobre.occurredAt),
      generadaEn: new Date(),
    });
  }

  /**
   * Costo de CPU del modelo de riesgo: ocupa el hilo PERFILAMIENTO_COSTO_MS.
   * Bloquea el event loop a proposito, como lo haria un calculo real en Node.
   */
  private modeloDeRiesgo(): void {
    if (this.costoMs <= 0) return;
    const fin = Date.now() + this.costoMs;
    let x = 0;
    while (Date.now() < fin) {
      x += Math.sqrt(x + 1);
    }
  }

  private buscarExistente(
    sobre: Sobre<CreditoOriginadoData>,
  ): Promise<OfertaVidaHipotecario | null> {
    return this.ofertas.findOne({
      where: [
        { eventId: sobre.eventId },
        { originacionId: sobre.data.originacionId },
      ],
    });
  }

  private esDuplicado(error: unknown): boolean {
    return (
      error instanceof QueryFailedError &&
      (error.driverError as { code?: string } | undefined)?.code ===
        UNIQUE_VIOLATION
    );
  }

  private aEvento(fila: OfertaVidaHipotecario): OfertaGeneradaData {
    return {
      ofertaId: fila.id,
      originacionId: fila.originacionId,
      socioId: fila.socioId,
      primaMensual: fila.primaMensual,
      sumaAsegurada: fila.sumaAsegurada,
      score: fila.score,
      origenScore: fila.origenScore,
      perfilDegradado: fila.perfilDegradado,
      originadaEn: new Date(fila.originadaEn).toISOString(),
      generadaEn: new Date(fila.generadaEn).toISOString(),
    };
  }

  private contarNueva(fila: OfertaVidaHipotecario): void {
    const lag =
      new Date(fila.generadaEn).getTime() -
      new Date(fila.originadaEn).getTime();
    this.ventana.procesadas++;
    if (fila.perfilDegradado) this.ventana.degradadas++;
    this.ventana.lagMsSuma += lag;
    this.ventana.lagMsMax = Math.max(this.ventana.lagMsMax, lag);
  }

  /** Una linea JSON por ventana: "metrica":"perfilamiento". */
  private volcar(): void {
    const v = this.ventana;
    if (v.procesadas + v.duplicadas === 0) return;
    this.logger.log(
      JSON.stringify({
        metrica: 'perfilamiento',
        replica: this.replica,
        ts: new Date().toISOString(),
        procesadas: v.procesadas,
        duplicadas: v.duplicadas,
        degradadas: v.degradadas,
        lagMsPromedio: v.procesadas
          ? Math.round(v.lagMsSuma / v.procesadas)
          : 0,
        lagMsMax: v.lagMsMax,
      }),
    );
    this.ventana = contadoresVacios();
  }

  onModuleDestroy(): void {
    clearInterval(this.timer);
  }
}
