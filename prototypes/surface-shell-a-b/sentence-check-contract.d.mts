// Narrow types for the same validation functions used by the archive server.
export function validSentenceRequest(value:unknown, projectId:string):value is {projectId:string; value:string};
export function validSentenceResult(value:unknown):value is {correct:boolean; feedback:string};
