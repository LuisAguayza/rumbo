import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useState, type FormEvent } from 'react'
import { api } from '../api/client'
import type { Role, User } from '../api/types'
import { useAuth } from '../auth/context'
import { Badge } from '../components/Badge'
import { PageHeader } from '../components/PageHeader'
import { RowAction, RowActions } from '../components/RowActions'
import { LoadingRow, SortableTh, Table, TableBody, TableHead, Td, Th, Tr } from '../components/Table'
import { Button, Card, ErrorMessage, Input, Select } from '../components/ui'
import { roleLabels, toOptions } from '../lib/labels'
import { byText, sortRows, type Comparators } from '../lib/sort'

const roleOptions = toOptions(roleLabels)

const SORTS: Comparators<User> = {
  nombre: (a, b) => byText(a.name, b.name),
  correo: (a, b) => byText(a.email, b.email),
  rol: (a, b) => byText(roleLabels[a.role], roleLabels[b.role]),
  // Activos primero.
  estado: (a, b) => Number(b.active) - Number(a.active),
}

export function UsersPage() {
  const { user: me } = useAuth()
  const queryClient = useQueryClient()
  const users = useQuery({ queryKey: ['users'], queryFn: () => api<User[]>('/users') })
  const [sort, setSort] = useState('')

  const update = useMutation({
    mutationFn: ({ id, ...changes }: { id: number; role?: Role; active?: boolean }) =>
      api<User>(`/users/${id}`, { method: 'PATCH', body: changes }),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['users'] }),
  })

  return (
    <div className="space-y-6">
      <PageHeader title="Usuarios" icon="usuarios" />
      <ErrorMessage error={users.error ?? update.error} />
      <Table>
        <TableHead>
          {[
            ['nombre', 'Nombre'],
            ['correo', 'Correo'],
            ['rol', 'Rol'],
            ['estado', 'Estado'],
          ].map(([column = '', label = '']) => (
            <SortableTh key={column} column={column} label={label} sort={sort} onSort={setSort} />
          ))}
          <Th>
            <span className="sr-only">Acciones</span>
          </Th>
        </TableHead>
        <TableBody>
          {users.isPending && <LoadingRow colSpan={5} />}
          {sortRows(users.data ?? [], sort, SORTS).map((user) => (
            <Tr key={user.id} className={user.active ? '' : 'text-kumo-subtle'}>
              <Td className="font-medium">{user.name}</Td>
              <Td>{user.email}</Td>
              <Td>
                <Select
                  aria-label={`Rol de ${user.name}`}
                  className="w-40"
                  value={user.role}
                  onChange={(value) => update.mutate({ id: user.id, role: value as Role })}
                  options={roleOptions}
                />
              </Td>
              <Td>{user.active ? <Badge tone="success">Activo</Badge> : <Badge>Inactivo</Badge>}</Td>
              <Td>
                {user.id !== me?.id && (
                  <RowActions label={`Acciones de ${user.name}`}>
                    <RowAction onClick={() => update.mutate({ id: user.id, active: !user.active })}>
                      {user.active ? 'Desactivar' : 'Reactivar'}
                    </RowAction>
                  </RowActions>
                )}
              </Td>
            </Tr>
          ))}
        </TableBody>
      </Table>
      <NewUserForm />
    </div>
  )
}

function NewUserForm() {
  const queryClient = useQueryClient()
  const [name, setName] = useState('')
  const [email, setEmail] = useState('')
  const [role, setRole] = useState<Role>('mechanic')
  const [password, setPassword] = useState('')

  const create = useMutation({
    mutationFn: () => api<User>('/users', { method: 'POST', body: { name, email, role, password } }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['users'] })
      setName('')
      setEmail('')
      setPassword('')
    },
  })

  function handleSubmit(event: FormEvent) {
    event.preventDefault()
    create.mutate()
  }

  return (
    <Card title="Nuevo usuario">
      <form onSubmit={handleSubmit} className="space-y-4">
        <ErrorMessage error={create.error} />
        <div className="grid grid-cols-4 gap-4">
          <Input label="Nombre" required value={name} onChange={(e) => setName(e.target.value)} />
          <Input label="Correo" type="email" required value={email} onChange={(e) => setEmail(e.target.value)} />
          <Select label="Rol" value={role} onChange={(value) => setRole(value as Role)} options={roleOptions} />
          <Input
            label="Contraseña temporal"
            required
            minLength={8}
            value={password}
            onChange={(e) => setPassword(e.target.value)}
          />
        </div>
        <div className="flex justify-end">
          <Button type="submit" variant="primary" loading={create.isPending}>
            Crear usuario
          </Button>
        </div>
      </form>
    </Card>
  )
}
