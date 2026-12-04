import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { TercerosClient } from '../clients/terceros.client';
import { ConsentimientoModule } from '../consentimiento/consentimiento.module';
import { OpenDataScoreService } from '../resiliencia/open-data-score.service';
import { ResilienciaController } from '../resiliencia/resiliencia.controller';
import { CotizacionController } from './cotizacion.controller';
import { CotizacionService } from './cotizacion.service';
import { Cotizacion } from './entities/cotizacion.entity';

@Module({
  imports: [TypeOrmModule.forFeature([Cotizacion]), ConsentimientoModule],
  controllers: [CotizacionController, ResilienciaController],
  providers: [CotizacionService, TercerosClient, OpenDataScoreService],
  exports: [CotizacionService, OpenDataScoreService],
})
export class CotizacionModule {}
