import { Message, SQSClient } from '@aws-sdk/client-sqs';
import {
  Injectable,
  Logger,
  OnApplicationBootstrap,
  OnApplicationShutdown,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { configAws } from '../eventos/aws-config';
import { ConsumidorSqs } from '../eventos/consumidor-sqs';
import { leerSobre } from '../eventos/sobre';
import {
  CreditoOriginadoData,
  TIPO_CREDITO_ORIGINADO,
} from './eventos-perfilamiento';
import { PerfilamientoService } from './perfilamiento.service';

/**
 * Worker de perfilamiento: consume distribucion.CreditoOriginado de la cola
 * cotizacion--distribucion-CreditoOriginado.
 *
 * Solo arranca con MODE=worker (o both). Corre en su propio ASG
 * (asg-perfilamiento), separado de asg-cotizacion: tactica de separacion de
 * cargas. Varias instancias leen la misma cola: consumidores competidores.
 * SQS_CONCURRENCIA x SQS_MAX_MENSAJES acota los mensajes en vuelo por
 * instancia: contrapresion.
 */
@Injectable()
export class PerfilamientoWorker
  implements OnApplicationBootstrap, OnApplicationShutdown
{
  private readonly logger = new Logger(PerfilamientoWorker.name);
  private consumidor?: ConsumidorSqs;

  constructor(
    private readonly config: ConfigService,
    private readonly perfilamiento: PerfilamientoService,
  ) {}

  onApplicationBootstrap(): void {
    const modo = this.config.get<string>('MODE', 'api');
    if (modo !== 'worker' && modo !== 'both') {
      this.logger.log(`MODE=${modo}: el worker de perfilamiento no arranca`);
      return;
    }
    const colaUrl = this.config.get<string>('SQS_COLA_CREDITOS_URL');
    if (!colaUrl) {
      throw new Error('MODE=worker exige SQS_COLA_CREDITOS_URL');
    }
    this.consumidor = new ConsumidorSqs({
      nombre: 'perfilamiento',
      colaUrl,
      cliente: new SQSClient(configAws(this.config)),
      concurrencia: Number(this.config.get<string>('SQS_CONCURRENCIA', '4')),
      maxMensajes: Number(this.config.get<string>('SQS_MAX_MENSAJES', '5')),
      procesar: (mensaje) => this.procesar(mensaje),
      logger: this.logger,
    });
    this.consumidor.iniciar();
  }

  private async procesar(mensaje: Message): Promise<void> {
    const sobre = leerSobre<CreditoOriginadoData>(mensaje.Body);
    if (sobre.type !== TIPO_CREDITO_ORIGINADO) {
      this.logger.warn(`Tipo inesperado ${sobre.type}; se descarta`);
      return;
    }
    await this.perfilamiento.procesar(sobre, 'eda');
  }

  async onApplicationShutdown(): Promise<void> {
    await this.consumidor?.detener();
  }
}
