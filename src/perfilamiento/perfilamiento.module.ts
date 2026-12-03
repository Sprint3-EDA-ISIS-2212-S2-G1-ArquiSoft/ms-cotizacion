import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { CotizacionModule } from '../cotizacion/cotizacion.module';
import { EventosModule } from '../eventos/eventos.module';
import { OfertaVidaHipotecario } from './oferta.entity';
import { PerfilamientoController } from './perfilamiento.controller';
import { PerfilamientoService } from './perfilamiento.service';
import { PerfilamientoWorker } from './perfilamiento.worker';

/** Perfilamiento y oferta de vida hipotecario (ASR de escalabilidad, sprint 3). */
@Module({
  imports: [
    TypeOrmModule.forFeature([OfertaVidaHipotecario]),
    CotizacionModule,
    EventosModule,
  ],
  controllers: [PerfilamientoController],
  providers: [PerfilamientoService, PerfilamientoWorker],
})
export class PerfilamientoModule {}
