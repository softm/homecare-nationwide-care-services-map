/** SOFTM-SAVED-MAP START 날짜:20261210 : 기존 저장 ID와 순서를 변경하지 않고 통합 담은 기관으로 진입 */
import {TYPES, basketIds} from './care-workspace.mjs';
export function savedMapUrl(href, preferredType = '', hasSaved = type => basketIds(type).length > 0) {
 const source = new URL(href), requested = source.searchParams.get('type');
 const type = TYPES.includes(requested) ? requested : TYPES.includes(preferredType) ? preferredType : TYPES.find(hasSaved) || 'daycare';
 const target = new URL('index.html', source);
 target.searchParams.set('type', type);
 target.searchParams.set('mode', 'map');
 target.searchParams.set('workspace', 'saved');
 return target.href;
}
if(typeof document !== 'undefined') {
 let preferred = '';
 try { preferred = localStorage.getItem('careCategory:v1') || ''; } catch {}
 location.replace(savedMapUrl(location.href, preferred));
}
/** SOFTM-SAVED-MAP END */
