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
import {
  ApiBearerAuth,
  ApiOperation,
  ApiTags,
  ApiUnprocessableEntityResponse,
} from '@nestjs/swagger';
import { RequirePermissions } from '../auth/decorators/require-permissions.decorator.js';
import { CustomerNotesService } from './customer-notes.service.js';
import { CustomersService } from './customers.service.js';
import {
  CreateCustomerDto,
  CreateNoteDto,
  type CustomerNoteResponseDto,
  type CustomerResponseDto,
  ListCustomersQuery,
  MergeCustomerDto,
  UpdateCustomerDto,
  UpdateNoteDto,
} from './dto/customer.dto.js';

@ApiTags('Clients')
@ApiBearerAuth('access-token')
@Controller('customers')
export class CustomersController {
  constructor(
    private readonly customers: CustomersService,
    private readonly notes: CustomerNotesService,
  ) {}

  @Get()
  @RequirePermissions('customers.view')
  @ApiOperation({
    summary: 'Clients (search: name, email, or phone in any format, partial numbers too)',
  })
  list(@Query() query: ListCustomersQuery) {
    return this.customers.list(query);
  }

  @Get(':id')
  @RequirePermissions('customers.view')
  @ApiOperation({ summary: 'One client' })
  get(@Param('id', ParseUUIDPipe) id: string): Promise<CustomerResponseDto> {
    return this.customers.get(id);
  }

  @Post()
  @RequirePermissions('customers.manage')
  @ApiOperation({ summary: 'Add a client (phone in local or international format)' })
  create(@Body() dto: CreateCustomerDto): Promise<CustomerResponseDto> {
    return this.customers.create(dto);
  }

  @Patch(':id')
  @RequirePermissions('customers.manage')
  @ApiOperation({ summary: 'Update a client; consent changes are recorded separately' })
  update(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateCustomerDto,
  ): Promise<CustomerResponseDto> {
    return this.customers.update(id, dto);
  }

  @Delete(':id')
  @HttpCode(HttpStatus.NO_CONTENT)
  @RequirePermissions('customers.manage')
  @ApiOperation({ summary: 'Delete a client (soft delete; history is kept)' })
  remove(@Param('id', ParseUUIDPipe) id: string): Promise<void> {
    return this.customers.remove(id);
  }

  @Post(':id/merge')
  @HttpCode(HttpStatus.OK)
  @RequirePermissions('customers.merge')
  @ApiOperation({
    summary: 'Merge a duplicate (sourceId) into this client; notes and appointments move here',
  })
  @ApiUnprocessableEntityResponse({ description: 'SAME_CUSTOMER' })
  merge(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: MergeCustomerDto,
  ): Promise<CustomerResponseDto> {
    return this.customers.merge(id, dto.sourceId);
  }

  @Get(':id/notes')
  @RequirePermissions('customers.view')
  @ApiOperation({ summary: 'Notes on a client, pinned first' })
  listNotes(@Param('id', ParseUUIDPipe) id: string): Promise<CustomerNoteResponseDto[]> {
    return this.notes.list(id);
  }

  @Post(':id/notes')
  @RequirePermissions('customers.manage')
  @ApiOperation({ summary: 'Add a note' })
  addNote(
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: CreateNoteDto,
  ): Promise<CustomerNoteResponseDto> {
    return this.notes.create(id, dto);
  }

  @Patch(':id/notes/:noteId')
  @RequirePermissions('customers.manage')
  @ApiOperation({ summary: 'Edit or pin a note' })
  updateNote(
    @Param('id', ParseUUIDPipe) id: string,
    @Param('noteId', ParseUUIDPipe) noteId: string,
    @Body() dto: UpdateNoteDto,
  ): Promise<CustomerNoteResponseDto> {
    return this.notes.update(id, noteId, dto);
  }

  @Delete(':id/notes/:noteId')
  @HttpCode(HttpStatus.NO_CONTENT)
  @RequirePermissions('customers.manage')
  @ApiOperation({ summary: 'Delete a note' })
  removeNote(
    @Param('id', ParseUUIDPipe) id: string,
    @Param('noteId', ParseUUIDPipe) noteId: string,
  ): Promise<void> {
    return this.notes.remove(id, noteId);
  }
}
