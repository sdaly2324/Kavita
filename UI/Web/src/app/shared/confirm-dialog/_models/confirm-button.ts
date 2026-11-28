export interface ConfirmButton {
    text: string;
    /**
     * Type for css class. ie) primary, secondary, danger
     */
    type: 'secondary' | 'primary' | 'danger';
    /**
     * Set => the dialog closes with this value instead of true/false (see ConfirmService.choose)
     */
    value?: string;
}