import type { WorkOrder } from '../api/types'
import { formatDate, formatMoney } from '../lib/format'
import { WORK_ORDER_DEFAULT_SORT } from '../lib/sort'
import { EmptyRow, LoadingRow, SortableTh, Table, TableBody, TableHead, Td, Tr } from './Table'
import { Link, Muted } from './ui'
import { PriorityLabel, WorkOrderStatusBadge } from './WorkOrderBadges'

export function WorkOrderTable({
  orders,
  showPlate = true,
  sort,
  onSort,
}: {
  orders?: WorkOrder[]
  showPlate?: boolean
  sort: string
  onSort: (sort: string) => void
}) {
  const columns = showPlate ? 8 : 7
  const header = (column: string, label: string, className?: string) => (
    <SortableTh
      column={column}
      label={label}
      sort={sort}
      defaultSort={WORK_ORDER_DEFAULT_SORT}
      onSort={onSort}
      className={className}
    />
  )
  return (
    <Table>
      <TableHead>
        {header('orden', 'Orden')}
        {showPlate && header('placa', 'Placa')}
        {header('descripcion', 'Descripción')}
        {header('prioridad', 'Prioridad')}
        {header('mecanico', 'Mecánico')}
        {header('abierta', 'Abierta')}
        {header('total', 'Total', 'text-right')}
        {header('estado', 'Estado')}
      </TableHead>
      <TableBody>
        {orders === undefined && <LoadingRow colSpan={columns} />}
        {orders?.length === 0 && <EmptyRow colSpan={columns}>No hay órdenes de trabajo.</EmptyRow>}
        {orders?.map((order) => (
          <Tr key={order.id}>
            <Td>
              <Link href={`/ordenes/${order.id}`}>{order.code}</Link>
            </Td>
            {showPlate && (
              <Td>
                <Link href={`/vehiculos/${order.vehicle_id}`} variant="current">
                  {order.plate}
                </Link>
              </Td>
            )}
            <Td className="max-w-xs truncate">{order.description}</Td>
            <Td>
              <PriorityLabel priority={order.priority} />
            </Td>
            <Td>{order.assignee_name ?? <Muted>Sin asignar</Muted>}</Td>
            <Td>{formatDate(order.opened_at)}</Td>
            <Td className="text-right">{formatMoney(order.total_usd)}</Td>
            <Td>
              <WorkOrderStatusBadge status={order.status} />
            </Td>
          </Tr>
        ))}
      </TableBody>
    </Table>
  )
}
