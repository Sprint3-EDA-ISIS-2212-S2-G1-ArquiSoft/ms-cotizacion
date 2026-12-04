import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { ScoreCacheService } from '../resiliencia/score-cache.service';
import { ConsentimientoRevocado } from './consentimiento-revocado.entity';
import { ConsentimientoConsumer } from './consentimiento.consumer';
import { ConsentimientoController } from './consentimiento.controller';
import { ConsentimientoService } from './consentimiento.service';

@Module({
  imports: [TypeOrmModule.forFeature([ConsentimientoRevocado])],
  controllers: [ConsentimientoController],
  providers: [ConsentimientoService, ConsentimientoConsumer, ScoreCacheService],
  exports: [ConsentimientoService, ScoreCacheService],
})
export class ConsentimientoModule {}
