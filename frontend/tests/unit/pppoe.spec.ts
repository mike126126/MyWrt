import {describe,it,expect} from 'vitest'
import {validPppoeCredential} from '@/api/routing-config'
describe('PPPoE input',()=>{it('bounds credentials and rejects controls',()=>{expect(validPppoeCredential('user@example.net')).toBe(true);expect(validPppoeCredential('')).toBe(false);expect(validPppoeCredential('x\ny')).toBe(false);expect(validPppoeCredential('a'.repeat(129))).toBe(false)})})
