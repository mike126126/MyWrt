import {describe,it,expect} from 'vitest'
import {validTailnetSettings} from '@/api/tailnet'
describe('Tailscale service settings',()=>{it('checks port, mode and boolean values',()=>{expect(validTailnetSettings('41641','nftables',true,false)).toBe(true);expect(validTailnetSettings('65536','nftables',true,false)).toBe(false);expect(validTailnetSettings('41641','custom',true,false)).toBe(false)})})
