export interface IGenericMessage {
    type?: string;
    to?: string;
    room?: string;
    broadcast?: true;
    content: any;
}
