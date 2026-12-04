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
  ConsentimientoRevocadoData,
  ConsentimientoService,
} from './consentimiento.service';

const TIPO_CONSENTIMIENTO_REVOCADO = 'identidad.ConsentimientoRevocado';

@Injectable()
export class ConsentimientoConsumer
  implements OnApplicationBootstrap, OnApplicationShutdown
{
  private readonly logger = new Logger(ConsentimientoConsumer.name);
  private consumidor?: ConsumidorSqs;

  constructor(
    private readonly config: ConfigService,
    private readonly consentimiento: ConsentimientoService,
  ) {}

  onApplicationBootstrap(): void {
    const habilitado =
      this.config.get<string>('EVENTOS_CONSENTIMIENTO_HABILITADOS', 'true') !==
      'false';
    const colaUrl = this.config.get<string>(
      'SQS_COLA_CONSENTIMIENTO_REVOCADO_URL',
    );
    if (!habilitado || !colaUrl) {
      this.logger.log(
        `Consumidor SQS de consentimiento desactivado (habilitado=${habilitado}, colaUrl=${Boolean(colaUrl)})`,
      );
      return;
    }

    this.consumidor = new ConsumidorSqs({
      nombre: 'cotizacion-consentimiento',
      colaUrl,
      cliente: new SQSClient(configAws(this.config)),
      concurrencia: Number(
        this.config.get<string>('SQS_CONCURRENCIA_CONSENTIMIENTO', '2'),
      ),
      maxMensajes: Number(
        this.config.get<string>('SQS_MAX_MENSAJES_CONSENTIMIENTO', '10'),
      ),
      procesar: (m) => this.procesar(m),
      logger: this.logger,
    });
    this.consumidor.iniciar();
  }

  private async procesar(mensaje: Message): Promise<void> {
    const sobre = leerSobre<ConsentimientoRevocadoData>(mensaje.Body);
    if (sobre.type !== TIPO_CONSENTIMIENTO_REVOCADO) {
      this.logger.warn(`Tipo inesperado ${sobre.type}; se descarta`);
      return;
    }
    await this.consentimiento.registrarRevocacion(sobre);
  }

  async onApplicationShutdown(): Promise<void> {
    await this.consumidor?.detener();
  }
}
