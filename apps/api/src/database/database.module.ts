import { Global, Module } from '@nestjs/common';

import { DRIZZLE_DB, PG_POOL } from './database.constants.js';
import { databaseProviders } from './database.provider.js';
import { DatabaseService } from './database.service.js';

@Global()
@Module({
  providers: [...databaseProviders, DatabaseService],
  exports: [PG_POOL, DRIZZLE_DB, DatabaseService],
})
export class DatabaseModule {}
