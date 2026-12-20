import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
} from '@nestjs/common';
import { ApiBearerAuth, ApiConflictResponse, ApiOperation, ApiTags } from '@nestjs/swagger';
import { RequirePermissions } from '../auth/decorators/require-permissions.decorator.js';
import {
  type CategoryResponseDto,
  CreateCategoryDto,
  CreateResourceDto,
  CreateServiceDto,
  ListResourcesQuery,
  ListServicesQuery,
  type ResourceResponseDto,
  type ServiceResponseDto,
  UpdateCategoryDto,
  UpdateResourceDto,
  UpdateServiceDto,
} from './dto/service.dto.js';
import { ResourcesService } from './resources.service.js';
import { ServiceCategoriesService } from './service-categories.service.js';
import { ServicesService } from './services.service.js';

@ApiTags('Services')
@ApiBearerAuth('access-token')
@Controller('services')
export class ServicesController {
  constructor(private readonly services: ServicesService) {}

  @Get()
  @RequirePermissions('services.view')
  @ApiOperation({ summary: 'The service catalogue (search: name)' })
  list(@Query() query: ListServicesQuery) {
    return this.services.list(query);
  }

  @Get('bookable/:branchId')
  @RequirePermissions('services.view')
  @ApiOperation({
    summary: 'Every active service with its price and duration at a branch (booking screen)',
  })
  bookable(@Param('branchId', ParseUUIDPipe) branchId: string): Promise<ServiceResponseDto[]> {
    return this.services.bookable(branchId);
  }

  @Get(':id')
  @RequirePermissions('services.view')
  @ApiOperation({ summary: 'One service' })
  get(@Param('id', ParseUUIDPipe) id: string): Promise<ServiceResponseDto> {
    return this.services.get(id);
  }

  @Post()
  @RequirePermissions('services.manage')
  @ApiOperation({ summary: 'Add a service' })
  create(@Body() dto: CreateServiceDto): Promise<ServiceResponseDto> {
    return this.services.create(dto);
  }

  @Patch(':id')
  @RequirePermissions('services.manage')
  @ApiOperation({ summary: 'Change a service; given lists (prices, add-ons, resources) replace' })
  update(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateServiceDto,
  ): Promise<ServiceResponseDto> {
    return this.services.update(id, dto);
  }

  @Delete(':id')
  @HttpCode(HttpStatus.NO_CONTENT)
  @RequirePermissions('services.manage')
  @ApiOperation({ summary: 'Delete a service (soft delete; past bookings keep it)' })
  remove(@Param('id', ParseUUIDPipe) id: string): Promise<void> {
    return this.services.remove(id);
  }
}

@ApiTags('Services')
@ApiBearerAuth('access-token')
@Controller('service-categories')
export class ServiceCategoriesController {
  constructor(private readonly categories: ServiceCategoriesService) {}

  @Get()
  @RequirePermissions('services.view')
  @ApiOperation({ summary: 'Service categories with their number of services' })
  list(): Promise<CategoryResponseDto[]> {
    return this.categories.list();
  }

  @Post()
  @RequirePermissions('services.manage')
  @ApiOperation({ summary: 'Add a category' })
  @ApiConflictResponse({ description: 'CATEGORY_NAME_TAKEN' })
  create(@Body() dto: CreateCategoryDto): Promise<CategoryResponseDto> {
    return this.categories.create(dto);
  }

  @Patch(':id')
  @RequirePermissions('services.manage')
  @ApiOperation({ summary: 'Rename or reorder a category' })
  update(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateCategoryDto,
  ): Promise<CategoryResponseDto> {
    return this.categories.update(id, dto);
  }

  @Delete(':id')
  @HttpCode(HttpStatus.NO_CONTENT)
  @RequirePermissions('services.manage')
  @ApiOperation({ summary: 'Delete a category; its services become uncategorised' })
  remove(@Param('id', ParseUUIDPipe) id: string): Promise<void> {
    return this.categories.remove(id);
  }
}

@ApiTags('Services')
@ApiBearerAuth('access-token')
@Controller('resources')
export class ResourcesController {
  constructor(private readonly resources: ResourcesService) {}

  @Get()
  @RequirePermissions('services.view')
  @ApiOperation({ summary: 'Rooms, chairs and equipment at branches you can access' })
  list(@Query() query: ListResourcesQuery): Promise<ResourceResponseDto[]> {
    return this.resources.list(query);
  }

  @Post()
  @RequirePermissions('services.manage')
  @ApiOperation({ summary: 'Add a resource to a branch' })
  create(@Body() dto: CreateResourceDto): Promise<ResourceResponseDto> {
    return this.resources.create(dto);
  }

  @Patch(':id')
  @RequirePermissions('services.manage')
  @ApiOperation({ summary: 'Rename, retype or deactivate a resource' })
  update(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateResourceDto,
  ): Promise<ResourceResponseDto> {
    return this.resources.update(id, dto);
  }

  @Delete(':id')
  @HttpCode(HttpStatus.NO_CONTENT)
  @RequirePermissions('services.manage')
  @ApiOperation({ summary: 'Delete a resource (soft delete)' })
  remove(@Param('id', ParseUUIDPipe) id: string): Promise<void> {
    return this.resources.remove(id);
  }
}
