import {
  BadRequestException,
  Body,
  Controller,
  Headers,
  HttpCode,
  Post,
} from '@nestjs/common';
import { isUUID } from 'class-validator';
import type { Sobre } from '../eventos/sobre';
import type {
  CreditoOriginadoData,
  OfertaGeneradaData,
} from './eventos-perfilamiento';
import { PerfilamientoService } from './perfilamiento.service';

/**
 * Linea base SINCRONA del ASR de originaciones (ORIGINACION_MODO=sync en
 * Distribucion): recibe el mismo sobre CreditoOriginado y devuelve la oferta en
 * la misma peticion, sobre las instancias de cotizacion en linea.
 */
@Controller('perfilamientos')
export class PerfilamientoController {
  constructor(private readonly perfilamiento: PerfilamientoService) {}

  @Post()
  @HttpCode(200)
  async perfilar(
    @Body() sobre: Sobre<CreditoOriginadoData>,
    @Headers('x-socio-id') socioId?: string,
  ): Promise<OfertaGeneradaData> {
    if (!socioId || !isUUID(socioId)) {
      throw new BadRequestException('Header X-Socio-Id requerido');
    }
    if (!sobre?.eventId || !sobre.data?.originacionId) {
      throw new BadRequestException('Cuerpo sin sobre CreditoOriginado');
    }
    if (sobre.data.socioId !== socioId) {
      throw new BadRequestException('El socio del cuerpo no coincide');
    }
    const { oferta } = await this.perfilamiento.procesar(sobre, 'sync');
    return oferta;
  }
}
