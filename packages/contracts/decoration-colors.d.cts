import type { DecorationTheme, DecorationPage, DecorationIssue, DecorationToken } from './src/decoration';
export function themeColors(theme:DecorationTheme,systemDark:boolean):{dark:boolean;tokens:Record<DecorationToken,string>;accent:string;background:string;problems:{token:DecorationToken;from:string;to:string;ratio:number}[]};
export function contrastIssues(theme:DecorationTheme,pages?:DecorationPage[]): DecorationIssue[];
export function blend(base:string,color:string,amount:number):string;
export function readable(color:string,background:string,minimum?:number):string;
export function contrast(a:string,b:string):number;
export function luminance(color:string):number;
export function hex(values:number[]):string;
export function rgb(hex:string):[number,number,number];
