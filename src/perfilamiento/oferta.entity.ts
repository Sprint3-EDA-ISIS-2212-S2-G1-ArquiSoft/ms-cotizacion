import { Column, Entity, PrimaryColumn } from 'typeorm';

/**
 * Oferta de vida hipotecario generada a partir de una originacion de credito
 * (journey 5; ASR de escalabilidad del sprint 3).
 *
 * Idempotencia: event_id (el del CreditoOriginado) y originacion_id son
 * unicos. Si el mismo evento llega dos veces (at-least-once de SQS), el
 * segundo INSERT choca y se reutiliza la fila existente: nunca hay dos
 * ofertas para la misma originacion.
 *
 * originada_en y generada_en son la medida del ASR: lag = generada_en -
 * originada_en (ver infra-eda/experimento/metricas.sql).
 */
@Entity('ofertas_vida_hipotecario')
export class OfertaVidaHipotecario {
  @PrimaryColumn('uuid')
  id!: string;

  /** eventId del CreditoOriginado que la produjo. */
  @Column({ name: 'event_id', type: 'uuid', unique: true })
  eventId!: string;

  /** eventId estable del OfertaVidaHipotecarioGenerada (se reusa al re-publicar). */
  @Column({ name: 'evento_oferta_id', type: 'uuid' })
  eventoOfertaId!: string;

  @Column({ name: 'originacion_id', type: 'uuid', unique: true })
  originacionId!: string;

  @Column({ name: 'socio_id', type: 'uuid' })
  socioId!: string;

  @Column({ name: 'referencia_credito', type: 'varchar', length: 64 })
  referenciaCredito!: string;

  @Column({ name: 'monto_credito', type: 'numeric', precision: 16, scale: 2 })
  montoCredito!: string;

  @Column({ name: 'plazo_meses', type: 'int' })
  plazoMeses!: number;

  @Column({ name: 'prima_mensual', type: 'numeric', precision: 14, scale: 2 })
  primaMensual!: string;

  @Column({ name: 'suma_asegurada', type: 'numeric', precision: 16, scale: 2 })
  sumaAsegurada!: string;

  @Column({ type: 'int' })
  score!: number;

  @Column({ name: 'origen_score', type: 'varchar', length: 10 })
  origenScore!: 'OPEN_DATA' | 'CACHE' | 'DEFECTO';

  @Column({ name: 'perfil_degradado', type: 'boolean' })
  perfilDegradado!: boolean;

  /** eda (worker) o sync (POST /perfilamientos, linea base). */
  @Column({ type: 'varchar', length: 4 })
  modo!: 'eda' | 'sync';

  /** Hostname del proceso que la calculo (para ver el reparto entre workers). */
  @Column({ type: 'varchar', length: 64 })
  worker!: string;

  @Column({ name: 'correlation_id', type: 'varchar', length: 64 })
  correlationId!: string;

  @Column({ name: 'originada_en', type: 'timestamptz' })
  originadaEn!: Date;

  @Column({ name: 'generada_en', type: 'timestamptz' })
  generadaEn!: Date;
}
